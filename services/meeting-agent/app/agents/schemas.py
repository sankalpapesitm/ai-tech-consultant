"""Structured Pydantic schemas for the 6-agent pipeline, 18 deliverables, and change reports."""

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class RequirementItem(BaseModel):
    id: str
    title: str
    description: str
    category: str = "functional"  # functional | non_functional | integration | compliance
    priority: str = "must_have"


class MeetingAnalysisOutput(BaseModel):
    client_goals: List[str]
    stakeholders: List[str]
    requirements: List[RequirementItem]
    constraints: List[str]
    deadlines: List[str]
    ambiguities: List[str]


class FeatureMappingItem(BaseModel):
    requirement_id: str
    requirement_title: str
    coverage: str  # native_config | partial_config | custom_dev
    recommended_approach: str
    citations: List[Dict[str, Any]] = Field(default_factory=list)


class ProductConsultantOutput(BaseModel):
    feature_mappings: List[FeatureMappingItem]
    existing_product_features: List[str]
    configuration_recommendations: List[str]


class SolutionArchitectOutput(BaseModel):
    technical_architecture: str
    native_configurations: List[str]
    custom_components: List[str]
    integrations: List[str]
    dependencies: List[str]
    risks: List[str]


class TaskEstimateItem(BaseModel):
    task_id: str
    title: str
    workstream: str  # Configuration | Custom Backend | Integration | Frontend/UX | QA & Testing | Deployment
    complexity: str  # Low | Medium | High
    role: str  # Engineering | Architecture | QA | PM
    hourly_rate: float
    hours_min: float
    hours_expected: float
    hours_max: float
    cost_expected: float
    assumptions: str


class EstimationOutput(BaseModel):
    tasks: List[TaskEstimateItem]
    total_hours_min: float
    total_hours_expected: float
    total_hours_max: float
    total_cost_min: float
    total_cost_expected: float
    total_cost_max: float
    timeline_weeks: int
    estimation_assumptions: List[str]


class DeliverablesPackage(BaseModel):
    executive_summary: str
    client_requirements: List[RequirementItem]
    scope_of_work: str
    functional_requirements: List[str]
    non_functional_requirements: List[str]
    technical_solution: str
    existing_product_features: List[str]
    custom_development_requirements: List[str]
    task_breakdown: List[TaskEstimateItem]
    developer_hour_estimates: Dict[str, Any]
    timeline: List[Dict[str, str]]
    cost_estimate: Dict[str, Any]
    assumptions: List[str]
    dependencies: List[str]
    exclusions: List[str]
    risks: List[str]
    acceptance_criteria: List[str]
    client_proposal: str


class ReviewerOutput(BaseModel):
    requirements_coverage_score: float
    missing_information: List[str]
    estimate_consistency_notes: List[str]
    contradictions: List[str]
    citations_verified: bool
    uncertainty_flags: List[str]
    requires_human_review: bool


class AgentTraceStep(BaseModel):
    agent_name: str
    role: str
    status: str
    duration_ms: float
    summary: str
    output_preview: Dict[str, Any]


class ScopeChangeReport(BaseModel):
    previous_version: str
    new_version: str
    newly_requested_requirements: List[str]
    changed_requirements: List[str]
    removed_requirements: List[str]
    unchanged_requirements: List[str]
    additional_hours_expected: float
    extra_cost_expected: float
    scope_creep_detected: bool
    timeline_impact: str
    existing_commitments: List[str]
    summary: str
