"""Follow-up meeting comparison engine detecting scope creep, cost, and timeline deltas."""

from typing import Any, Dict
from app.agents.schemas import ScopeChangeReport


def compare_scope_versions(
    previous_label: str,
    prev_deliverables: Dict[str, Any],
    new_label: str,
    new_deliverables: Dict[str, Any],
) -> ScopeChangeReport:
    prev_reqs = {r["title"]: r for r in prev_deliverables.get("client_requirements", [])}
    new_reqs = {r["title"]: r for r in new_deliverables.get("client_requirements", [])}

    prev_titles = set(prev_reqs.keys())
    new_titles = set(new_reqs.keys())

    newly_requested = sorted(new_titles - prev_titles)
    removed = sorted(prev_titles - new_titles)
    common = sorted(prev_titles & new_titles)

    changed = []
    unchanged = []
    for title in common:
        if prev_reqs[title].get("description") != new_reqs[title].get("description"):
            changed.append(title)
        else:
            unchanged.append(title)

    prev_hours = float(prev_deliverables.get("developer_hour_estimates", {}).get("total_hours_expected", 0.0))
    new_hours = float(new_deliverables.get("developer_hour_estimates", {}).get("total_hours_expected", 0.0))
    delta_hours = round(new_hours - prev_hours, 1)

    prev_cost = float(prev_deliverables.get("cost_estimate", {}).get("total_cost_expected", 0.0))
    new_cost = float(new_deliverables.get("cost_estimate", {}).get("total_cost_expected", 0.0))
    delta_cost = round(new_cost - prev_cost, 2)

    prev_weeks = len(prev_deliverables.get("timeline", []))
    new_weeks = len(new_deliverables.get("timeline", []))
    over_budget = bool(new_deliverables.get("cost_estimate", {}).get("over_budget", False))
    scope_creep = len(newly_requested) > 0 and (delta_hours > 0 or over_budget)

    timeline_impact = (
        f"Additional +{delta_hours} expected engineering hours may push delivery beyond fixed commitments unless phased."
        if delta_hours > 0
        else f"Net effort decreased by {abs(delta_hours)} hours ({prev_weeks} -> {new_weeks} phases)."
    )

    commitments = list(prev_deliverables.get("acceptance_criteria", [])[:2])
    summary = (
        f"Comparison {previous_label} -> {new_label}: +{len(newly_requested)} added, "
        f"-{len(removed)} removed, {len(changed)} modified, {len(unchanged)} unchanged. "
        f"Effort delta: {delta_hours:+.1f} hrs | Cost delta: ${delta_cost:+,.2f}."
    )

    return ScopeChangeReport(
        previous_version=previous_label,
        new_version=new_label,
        newly_requested_requirements=newly_requested,
        changed_requirements=changed,
        removed_requirements=removed,
        unchanged_requirements=unchanged,
        additional_hours_expected=delta_hours,
        extra_cost_expected=delta_cost,
        scope_creep_detected=scope_creep,
        timeline_impact=timeline_impact,
        existing_commitments=commitments,
        summary=summary,
    )
