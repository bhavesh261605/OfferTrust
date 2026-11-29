import { RULE_CATALOG, SEVERITY_ORDER, SEVERITY_WEIGHT, type RuleId } from './catalog';
import { ALL_RULES } from './rules';
import type { AnalysisContext, AnalysisResult, Finding, RiskLevel, Rule } from './types';

export const ENGINE_VERSION = '1.0.0';

export function riskFromFindings(findings: readonly Pick<Finding, 'severity'>[]): { riskScore: number; riskLevel: RiskLevel } {
  const riskScore = Math.min(100, findings.reduce((sum, finding) => sum + SEVERITY_WEIGHT[finding.severity], 0));
  const hasHigh = findings.some((finding) => finding.severity === 'high');
  const riskLevel: RiskLevel = hasHigh || riskScore >= 60 ? 'high' : riskScore >= 15 ? 'medium' : 'low';
  return { riskScore, riskLevel };
}

/**
 * Runs every rule and returns explainable findings with an aggregate risk level.
 * LOW: no major inconsistencies. MEDIUM: needs additional verification.
 * HIGH: significant anomalies warrant investigation. None of these is proof of fraud.
 */
export function analyzeOffer(context: AnalysisContext, rules: readonly Rule[] = ALL_RULES): AnalysisResult {
  const detectedAt = context.now.toISOString();
  const findings: Finding[] = rules
    .flatMap((rule) => rule(context))
    .map((ruleHit) => {
      const definition = RULE_CATALOG[ruleHit.ruleId as RuleId];
      if (!definition) throw new Error(`Unknown rule ${ruleHit.ruleId}`);
      return {
        ruleId: ruleHit.ruleId,
        category: definition.category,
        severity: definition.severity,
        title: definition.title,
        description: ruleHit.description,
        evidence: ruleHit.evidence,
        recommendation: definition.recommendation,
        detectedAt,
      };
    })
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.ruleId.localeCompare(b.ruleId));

  return { engineVersion: ENGINE_VERSION, ...riskFromFindings(findings), findings };
}
