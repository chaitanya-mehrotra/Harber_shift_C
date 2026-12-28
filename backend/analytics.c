#include "backend.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    int outgoing_routes;
    int incoming_routes;
    int shipments_origin;
    int shipments_destination;
    int leg_visits;
    int disruption_count;
    int disruption_days;
    int severity_sum;
    int sim_wait_days;
    int sim_affected_calls;
} PortStats;

static void add_status_bucket(Json *arr, const char *status, int count) {
    Json *obj = cJSON_CreateObject();
    cJSON_AddStringToObject(obj, "status", status);
    cJSON_AddNumberToObject(obj, "count", count);
    cJSON_AddItemToArray(arr, obj);
}

static void add_event_bucket(Json *arr, const char *type, int count, int days) {
    Json *obj = cJSON_CreateObject();
    cJSON_AddStringToObject(obj, "event_type", type);
    cJSON_AddNumberToObject(obj, "count", count);
    cJSON_AddNumberToObject(obj, "total_days", days);
    cJSON_AddItemToArray(arr, obj);
}

/* Each trial starts from the same query, with exactly one event. */
static Json *sensitivity(const Network *net, Json *query, Json *sim, Error *error) {
    Json *trial = clone(query);
    Json *example = NULL;
    Json *event = cJSON_GetArrayItem(get(sim, "events"), 0);
    cJSON_DeleteItemFromObjectCaseSensitive(trial, "sample_ids");
    cJSON_DeleteItemFromObjectCaseSensitive(trial, "event");
    if (!event) {
        push(cJSON_AddArrayToObject(trial, "sample_ids"), "E001");
        example = simulate(net, trial, error);
        event = cJSON_GetArrayItem(get(example, "events"), 0);
        cJSON_DeleteItemFromObjectCaseSensitive(trial, "sample_ids");
        if (!event) {
            cJSON_Delete(example);
            cJSON_Delete(trial);
            return NULL;
        }
    }

    Json *out = cJSON_CreateObject();
    cJSON_AddStringToObject(out, "data_origin", "synthetic");
    cJSON_AddBoolToObject(out, "example", example != NULL);
    put(out, "event", event);
    Json *durations = cJSON_AddArrayToObject(out, "durations");
    Json *closures = cJSON_AddArrayToObject(out, "closures");
    put(trial, "event", event);
    Json *variant = get(trial, "event");
    int unavailable = 0;
    for (int days = 1; days <= 14; ++days) {
        cJSON_SetNumberValue(get(variant, "duration_days"), days);
        Json *result = simulate(net, trial, error);
        if (!result) goto cleanup;
        Json *row = cJSON_CreateObject();
        cJSON_AddItemToArray(durations, row);
        cJSON_AddNumberToObject(row, "days", days);
        put(row, "penalty_inr", get(result, "estimated_penalties_inr"));
        Json *choices = cJSON_AddObjectToObject(row, "recommendations");
        each(recovery, get(result, "recovery"))
            put(choices, str(recovery, "shipment_id"), get(recovery, "recommended_id"));
        unavailable |= cJSON_IsTrue(get(get(result, "prediction"), "ml_unavailable"));
        cJSON_Delete(result);
    }
    cJSON_AddBoolToObject(out, "ml_unavailable", unavailable);
    cJSON_SetNumberValue(get(variant, "duration_days"), num(event, "duration_days"));
    cJSON_SetValuestring(get(variant, "port_status"), "closed");
    for (int i = 0; i < net->np; ++i) {
        Json *port = net->ports[i];
        cJSON_SetValuestring(get(variant, "port_id"), str(port, "port_id"));
        Json *result = simulate(net, trial, error);
        if (!result) goto cleanup;
        Json *row = cJSON_CreateObject();
        cJSON_AddItemToArray(closures, row);
        put(row, "port_id", get(port, "port_id"));
        put(row, "port_name", get(port, "port_name"));
        put(row, "penalty_inr", get(result, "estimated_penalties_inr"));
        cJSON_Delete(result);
    }
cleanup:
    cJSON_Delete(example);
    cJSON_Delete(trial);
    if (error->message[0]) {
        cJSON_Delete(out);
        return NULL;
    }
    return out;
}

Json *analytics(const Network *net, Json *query, Error *error) {
    Json *sim = NULL;
    int compare = query && read_bool(query, "include_sensitivity", error);
    if (error->message[0]) return NULL;
    if (query) {
        sim = simulate(net, query, error);
        if (!sim) return NULL;
    }

    int np = net->np;
    PortStats *stats = calloc((size_t)np, sizeof *stats);
    if (!stats) {
        cJSON_Delete(sim);
        fail(error, "Could not allocate analytics workspace");
        return NULL;
    }

    int open_routes = 0, restricted_routes = 0, closed_routes = 0, synthetic_routes = 0;
    double transit_sum = 0, cost_sum = 0;
    for (int i = 0; i < net->ne; ++i) {
        Json *edge = net->edges[i];
        int from = net->from[i], to = net->to[i];
        if (from >= 0 && from < np) ++stats[from].outgoing_routes;
        if (to >= 0 && to < np) ++stats[to].incoming_routes;
        const char *st = str(edge, "status");
        if (eq(st, "open")) ++open_routes;
        else if (eq(st, "restricted")) ++restricted_routes;
        else if (eq(st, "closed")) ++closed_routes;
        if (eq(str(edge, "data_origin"), "synthetic")) ++synthetic_routes;
        transit_sum += num(edge, "transit_days");
        cost_sum += num(edge, "cost_inr_per_container");
    }

    int planned = 0, in_transit = 0, delivered = 0, cancelled = 0;
    each(shipment, get(net->root, "shipments")) {
        int orig = port_index(net, str(shipment, "origin_port_id"));
        int dest = port_index(net, str(shipment, "destination_port_id"));
        if (orig >= 0 && orig < np) ++stats[orig].shipments_origin;
        if (dest >= 0 && dest < np) ++stats[dest].shipments_destination;
        const char *st = str(shipment, "status");
        if (eq(st, "planned")) ++planned;
        else if (eq(st, "in_transit")) ++in_transit;
        else if (eq(st, "delivered")) ++delivered;
        else if (eq(st, "cancelled")) ++cancelled;
    }

    each(leg, get(net->root, "shipment_legs")) {
        int ei = edge_index(net, str(leg, "route_id"));
        if (ei < 0) continue;
        int from = net->from[ei], to = net->to[ei];
        if (from >= 0 && from < np) ++stats[from].leg_visits;
        if (to >= 0 && to < np) ++stats[to].leg_visits;
    }

    int strike_n = 0, strike_d = 0, cong_n = 0, cong_d = 0;
    int equip_n = 0, equip_d = 0, weather_n = 0, weather_d = 0;
    each(ev, get(net->root, "disruptions")) {
        int pi = port_index(net, str(ev, "port_id"));
        int dur = (int)num(ev, "expected_duration_days");
        int sev = (int)num(ev, "severity_1_to_5");
        if (pi >= 0 && pi < np) {
            ++stats[pi].disruption_count;
            stats[pi].disruption_days += dur;
            stats[pi].severity_sum += sev;
        }
        const char *et = str(ev, "event_type");
        if (eq(et, "strike")) { ++strike_n; strike_d += dur; }
        else if (eq(et, "congestion")) { ++cong_n; cong_d += dur; }
        else if (eq(et, "equipment_failure")) { ++equip_n; equip_d += dur; }
        else if (eq(et, "severe_weather")) { ++weather_n; weather_d += dur; }
    }

    if (sim) {
        each(impact, get(sim, "impacts")) {
            each(call, get(impact, "calls")) {
                int pi = port_index(net, str(call, "port_id"));
                if (pi >= 0 && pi < np) {
                    ++stats[pi].sim_affected_calls;
                    stats[pi].sim_wait_days += (int)num(call, "wait_days");
                }
            }
        }
    }

    Json *out = cJSON_CreateObject();
    Json *port_arr = cJSON_AddArrayToObject(out, "port_activity");
    for (int i = 0; i < np; ++i) {
        Json *p = net->ports[i];
        Json *row = cJSON_CreateObject();
        cJSON_AddStringToObject(row, "port_id", str(p, "port_id"));
        cJSON_AddStringToObject(row, "port_name", str(p, "port_name"));
        cJSON_AddStringToObject(row, "country", str(p, "country"));
        const char *state = str(p, "state");
        if (*state) cJSON_AddStringToObject(row, "state", state);
        cJSON_AddNumberToObject(row, "outgoing_routes", stats[i].outgoing_routes);
        cJSON_AddNumberToObject(row, "incoming_routes", stats[i].incoming_routes);
        cJSON_AddNumberToObject(row, "total_routes", stats[i].outgoing_routes + stats[i].incoming_routes);
        cJSON_AddNumberToObject(row, "shipments_origin", stats[i].shipments_origin);
        cJSON_AddNumberToObject(row, "shipments_destination", stats[i].shipments_destination);
        cJSON_AddNumberToObject(row, "leg_visits", stats[i].leg_visits);
        cJSON_AddNumberToObject(row, "disruption_count", stats[i].disruption_count);
        cJSON_AddNumberToObject(row, "disruption_days", stats[i].disruption_days);
        cJSON_AddNumberToObject(row, "avg_severity",
            stats[i].disruption_count ? (double)stats[i].severity_sum / stats[i].disruption_count : 0.0);
        cJSON_AddNumberToObject(row, "sim_affected_calls", stats[i].sim_affected_calls);
        cJSON_AddNumberToObject(row, "sim_wait_days", stats[i].sim_wait_days);
        cJSON_AddItemToArray(port_arr, row);
    }

    Json *status_arr = cJSON_AddArrayToObject(out, "shipment_status_distribution");
    add_status_bucket(status_arr, "planned", planned);
    add_status_bucket(status_arr, "in_transit", in_transit);
    add_status_bucket(status_arr, "delivered", delivered);
    add_status_bucket(status_arr, "cancelled", cancelled);

    Json *ev_arr = cJSON_AddArrayToObject(out, "disruption_type_distribution");
    add_event_bucket(ev_arr, "strike", strike_n, strike_d);
    add_event_bucket(ev_arr, "congestion", cong_n, cong_d);
    add_event_bucket(ev_arr, "equipment_failure", equip_n, equip_d);
    add_event_bucket(ev_arr, "severe_weather", weather_n, weather_d);

    Json *route_summary = cJSON_AddObjectToObject(out, "route_summary");
    cJSON_AddNumberToObject(route_summary, "total_routes", net->ne);
    cJSON_AddNumberToObject(route_summary, "open_routes", open_routes);
    cJSON_AddNumberToObject(route_summary, "restricted_routes", restricted_routes);
    cJSON_AddNumberToObject(route_summary, "closed_routes", closed_routes);
    cJSON_AddNumberToObject(route_summary, "synthetic_routes", synthetic_routes);
    cJSON_AddNumberToObject(route_summary, "avg_transit_days", net->ne ? transit_sum / net->ne : 0.0);
    cJSON_AddNumberToObject(route_summary, "avg_cost_inr_per_container", net->ne ? cost_sum / net->ne : 0.0);

    if (sim) {
        if (compare) {
            Json *analysis = sensitivity(net, query, sim, error);
            if (!analysis) {
                free(stats);
                cJSON_Delete(sim);
                cJSON_Delete(out);
                return NULL;
            }
            cJSON_AddItemToObject(out, "sensitivity", analysis);
        }
        Json *sim_summary = cJSON_AddObjectToObject(out, "simulation_summary");
        int total_s = (int)num(sim, "total_shipments");
        int affected_s = cJSON_GetArraySize(get(sim, "affected_shipment_ids"));
        int delayed_s = 0, on_time_s = 0;
        double baseline_freight = 0, fastest_freight = 0, cheapest_freight = 0, min_recovery = 0;
        int has_fastest = 0, has_cheapest = 0, has_min_rec = 0;

        Json *delay_arr = cJSON_AddArrayToObject(sim_summary, "delay_distribution");
        each(impact, get(sim, "impacts")) {
            Day base = day(str(impact, "baseline_eta"));
            Day rev = day(str(impact, "revised_eta"));
            int delay_days = (base >= 0 && rev >= 0 && rev > base) ? (rev - base) : 0;
            int late_days = (int)num(impact, "late_days");
            double pen = late_days * num(impact, "penalty_per_day");
            if (delay_days > 0 || late_days > 0) ++delayed_s;
            else ++on_time_s;
            Json *drow = cJSON_CreateObject();
            cJSON_AddStringToObject(drow, "shipment_id", str(impact, "shipment_id"));
            cJSON_AddStringToObject(drow, "contract_id", str(impact, "contract_id"));
            cJSON_AddNumberToObject(drow, "delay_days", delay_days);
            cJSON_AddNumberToObject(drow, "late_days", late_days);
            cJSON_AddNumberToObject(drow, "slack_days", num(impact, "slack_days"));
            cJSON_AddNumberToObject(drow, "penalty_inr", pen);
            cJSON_AddItemToArray(delay_arr, drow);
        }

        Json *rec_arr = cJSON_AddArrayToObject(sim_summary, "recovery_comparison");
        each(rec, get(sim, "recovery")) {
            const char *sid = str(rec, "shipment_id");
            const char *rec_id = str(rec, "recommended_id");
            double best_for_ship = 0;
            int has_best = 0;
            each(opt, get(rec, "options")) {
                const char *oid = str(opt, "option_id");
                const char *okind = str(opt, "kind");
                const char *ost = str(opt, "status");
                Json *rrow = cJSON_CreateObject();
                cJSON_AddStringToObject(rrow, "shipment_id", sid);
                cJSON_AddStringToObject(rrow, "option_id", oid);
                cJSON_AddStringToObject(rrow, "kind", okind);
                cJSON_AddStringToObject(rrow, "status", ost);
                cJSON_AddBoolToObject(rrow, "recommended", eq(oid, rec_id));
                cJSON_AddStringToObject(rrow, "reason", str(opt, "reason"));
                if (!eq(ost, "rejected")) {
                    double fr = num(opt, "freight_inr");
                    double pn = num(opt, "penalty_inr");
                    double pu = cJSON_IsNull(get(opt, "purchase_inr")) ? 0.0 : num(opt, "purchase_inr");
                    double tot = cJSON_IsNull(get(opt, "total_future_inr")) ? (fr + pn) : num(opt, "total_future_inr");
                    cJSON_AddStringToObject(rrow, "eta", str(opt, "eta"));
                    cJSON_AddNumberToObject(rrow, "late_days", num(opt, "late_days"));
                    cJSON_AddNumberToObject(rrow, "freight_inr", fr);
                    cJSON_AddNumberToObject(rrow, "penalty_inr", pn);
                    cJSON_AddNumberToObject(rrow, "total_cost_inr", tot);
                    if (eq(okind, "wait")) baseline_freight += fr;
                    if (eq(oid, "reroute-fastest")) { fastest_freight += fr; has_fastest = 1; }
                    if (eq(oid, "reroute-cheapest")) { cheapest_freight += fr; has_cheapest = 1; }
                    if (eq(ost, "feasible") && (!has_best || tot < best_for_ship)) {
                        best_for_ship = tot;
                        has_best = 1;
                    }
                    (void)pu;
                }
                cJSON_AddItemToArray(rec_arr, rrow);
            }
            if (has_best) {
                min_recovery += best_for_ship;
                has_min_rec = 1;
            }
        }

        cJSON_AddNumberToObject(sim_summary, "total_shipments", total_s);
        cJSON_AddNumberToObject(sim_summary, "affected_shipments", affected_s);
        cJSON_AddNumberToObject(sim_summary, "delayed_shipments", delayed_s);
        cJSON_AddNumberToObject(sim_summary, "on_time_shipments", total_s > delayed_s ? total_s - delayed_s : on_time_s);
        cJSON_AddNumberToObject(sim_summary, "estimated_penalties_inr", num(sim, "estimated_penalties_inr"));
        cJSON_AddBoolToObject(sim_summary, "manufacturing", cJSON_IsTrue(get(sim, "manufacturing")));

        Json *fin = cJSON_AddObjectToObject(sim_summary, "financial_impact");
        cJSON_AddNumberToObject(fin, "estimated_penalties_inr", num(sim, "estimated_penalties_inr"));
        cJSON_AddNumberToObject(fin, "baseline_freight_inr", baseline_freight);
        if (has_fastest) cJSON_AddNumberToObject(fin, "fastest_reroute_freight_inr", fastest_freight);
        else cJSON_AddNullToObject(fin, "fastest_reroute_freight_inr");
        if (has_cheapest) cJSON_AddNumberToObject(fin, "cheapest_reroute_freight_inr", cheapest_freight);
        else cJSON_AddNullToObject(fin, "cheapest_reroute_freight_inr");
        if (has_min_rec) cJSON_AddNumberToObject(fin, "best_recovery_total_inr", min_recovery);
        else cJSON_AddNullToObject(fin, "best_recovery_total_inr");

        cJSON_Delete(sim);
    }

    free(stats);
    return out;
}
