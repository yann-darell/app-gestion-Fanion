import { supabase } from "./supabaseClient";
import { OFFICIAL_PRIMARY_COMPETENCES, CompetenceConfig, CriterionConfig } from "./primaryBulletinPdfService";
import { deduplicatePrimarySubEvaluations } from "./gradeCalculations";

export interface ApcScaleRecord {
  id?: string;
  class_id?: string;
  level: string;
  sub_evaluation_id?: string;
  competence_code: string;
  criterion_label: string;
  max_score: number;
}

function normalizeDomainCode(code: string): string {
  const cleaned = (code || "").replace(/^COMPÉTENCES?\s+/i, "").trim().toUpperCase();
  return cleaned === "6A2" ? "3A" : cleaned;
}

function normalizeCriterionLabel(label: string): string {
  return (label || "").replace(/^\d+\s*:\s*/, "").trim().toLowerCase();
}

/**
 * Récupère la liste des compétences et leurs barèmes pour une classe ou un niveau.
 * Synchronise avec les domaines et sous-évaluations réels en base (sans doublons).
 */
export async function getPrimaryScalesForClass(
  classId: string,
  classLevel: string
): Promise<CompetenceConfig[]> {
  const [{ data: domains }, { data: subs }, { data: scales }] = await Promise.all([
    supabase.from("primary_domains").select("id, code, name, order_index").order("order_index", { ascending: true }),
    supabase.from("primary_sub_evaluations").select("id, domain_id, label, order_index").order("order_index", { ascending: true }),
    supabase
      .from("primary_scales")
      .select("id, class_id, level, sub_evaluation_id, max_score, primary_sub_evaluations(id, label, domain_id, primary_domains(code, name))")
      .or(`class_id.eq.${classId},level.eq.${classLevel}`),
  ]);

  const cleanedSubs = deduplicatePrimarySubEvaluations(subs || []);

  // Mapper les barèmes par sub_evaluation_id ET par [code_normalisé + critère_normalisé] (priorité class_id)
  const scaleBySubId: Record<string, number> = {};
  const scaleByDomainNormLabel: Record<string, number> = {};

  const prioritySortedScales = [...(scales || [])].sort((a: any, b: any) => {
    const aIsClass = a.class_id === classId ? 1 : 0;
    const bIsClass = b.class_id === classId ? 1 : 0;
    return aIsClass - bIsClass;
  });

  prioritySortedScales.forEach((sc: any) => {
    const val = Number(sc.max_score);
    if (sc.sub_evaluation_id) {
      scaleBySubId[sc.sub_evaluation_id] = val;
    }
    const sub = sc.primary_sub_evaluations;
    if (sub?.label && sub?.primary_domains?.code) {
      const key = `${normalizeDomainCode(sub.primary_domains.code)}_${normalizeCriterionLabel(sub.label)}`;
      scaleByDomainNormLabel[key] = val;
    }
  });

  const domainByCode = new Map<string, any>();
  const domainByOrder = new Map<number, any>();
  (domains || []).forEach((d: any) => {
    if (d.code) domainByCode.set(normalizeDomainCode(d.code), d);
    if (typeof d.order_index === "number") domainByOrder.set(d.order_index, d);
  });

  return OFFICIAL_PRIMARY_COMPETENCES.map((comp) => {
    const normCode = normalizeDomainCode(comp.code);
    const dbDomain = domainByCode.get(normCode) || domainByOrder.get(comp.order);
    const domainSubs = dbDomain ? cleanedSubs.filter((s: any) => s.domain_id === dbDomain.id) : [];

    const criteria: CriterionConfig[] = comp.criteria.map((crit) => {
      const normCrit = normalizeCriterionLabel(crit.label);
      const matchedSub =
        domainSubs.find((s: any) => normalizeCriterionLabel(s.label) === normCrit) ||
        domainSubs.find((s: any) => s.order_index === crit.order);

      const customMax =
        (matchedSub && scaleBySubId[matchedSub.id] !== undefined ? scaleBySubId[matchedSub.id] : undefined) ??
        scaleByDomainNormLabel[`${normCode}_${normCrit}`];

      return {
        ...crit,
        subCode: matchedSub?.id || crit.subCode,
        defaultMax: customMax !== undefined ? customMax : crit.defaultMax,
      };
    });

    // Inclure toute sous-évaluation supplémentaire existant en base pour cette compétence
    const coveredNorms = new Set(criteria.map((c) => normalizeCriterionLabel(c.label)));
    domainSubs.forEach((s: any) => {
      const norm = normalizeCriterionLabel(s.label);
      if (norm && !coveredNorms.has(norm)) {
        coveredNorms.add(norm);
        const customMax = scaleBySubId[s.id] ?? scaleByDomainNormLabel[`${normCode}_${norm}`];
        criteria.push({
          label: s.label,
          order: s.order_index ?? criteria.length + 1,
          defaultMax: customMax !== undefined ? customMax : 10,
          subCode: s.id,
        });
      }
    });

    criteria.sort((a, b) => a.order - b.order);

    return {
      ...comp,
      criteria,
    };
  });
}

/**
 * Enregistre les barèmes personnalisés pour une classe
 */
export async function savePrimaryScalesForClass(
  classId: string,
  classLevel: string,
  competences: CompetenceConfig[]
): Promise<void> {
  const [{ data: domains }, { data: subs }] = await Promise.all([
    supabase.from("primary_domains").select("id, code, order_index"),
    supabase.from("primary_sub_evaluations").select("id, domain_id, label, order_index").order("order_index", { ascending: true }),
  ]);

  const cleanedSubs = deduplicatePrimarySubEvaluations(subs || []);

  const domainMapByCode: Record<string, string> = {};
  const domainMapByOrder: Record<number, string> = {};
  (domains || []).forEach((d: any) => {
    if (d.code) domainMapByCode[normalizeDomainCode(d.code)] = d.id;
    if (typeof d.order_index === "number") domainMapByOrder[d.order_index] = d.id;
  });

  const subMapByNormLabel: Record<string, string> = {};
  const subMapByOrder: Record<string, string> = {};
  cleanedSubs.forEach((s: any) => {
    const norm = normalizeCriterionLabel(s.label);
    if (norm) subMapByNormLabel[`${s.domain_id}_${norm}`] = s.id;
    subMapByOrder[`${s.domain_id}_${s.order_index}`] = s.id;
  });

  const recordsToUpsert: {
    class_id: string;
    level: string;
    sub_evaluation_id: string;
    max_score: number;
  }[] = [];

  for (const comp of competences) {
    const normCode = normalizeDomainCode(comp.code);
    const domainId = domainMapByCode[normCode] || domainMapByOrder[comp.order];

    for (const crit of comp.criteria) {
      const normCrit = normalizeCriterionLabel(crit.label);
      const subId =
        crit.subCode ||
        (domainId
          ? subMapByNormLabel[`${domainId}_${normCrit}`] || subMapByOrder[`${domainId}_${crit.order}`]
          : null);

      if (subId) {
        recordsToUpsert.push({
          class_id: classId,
          level: classLevel,
          sub_evaluation_id: subId,
          max_score: crit.defaultMax,
        });
      }
    }
  }

  if (recordsToUpsert.length === 0) return;

  // Récupérer les ids des enregistrements existants pour cette classe
  const { data: existingRecords, error: fetchErr } = await supabase
    .from("primary_scales")
    .select("id, sub_evaluation_id")
    .eq("class_id", classId);

  if (fetchErr) {
    console.error("Erreur lecture primary_scales existantes:", fetchErr);
  }

  const existingMap = new Map<string, string>();
  (existingRecords || []).forEach((r: any) => {
    existingMap.set(r.sub_evaluation_id, r.id);
  });

  const updates: any[] = [];
  const inserts: any[] = [];

  for (const rec of recordsToUpsert) {
    const existingId = existingMap.get(rec.sub_evaluation_id);
    if (existingId) {
      updates.push({ ...rec, id: existingId });
    } else {
      inserts.push(rec);
    }
  }

  if (updates.length > 0) {
    const { error: upErr } = await supabase
      .from("primary_scales")
      .upsert(updates);
    if (upErr) throw upErr;
  }

  if (inserts.length > 0) {
    const { error: insErr } = await supabase
      .from("primary_scales")
      .insert(inserts);
    if (insErr) throw insErr;
  }
}
