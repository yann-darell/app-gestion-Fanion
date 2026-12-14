import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deduplicatePrimarySubEvaluations, calculatePrimaryDomainScore } from "../gradeCalculations";

describe("Déduplication des sous-évaluations APC Primaire", () => {
  it("supprime le deuxième 'Pratique' sur la dernière compétence tout en conservant le premier", () => {
    const input = [
      { id: "1", domain_id: "dom-6a2", label: "1: Orale", order_index: 1 },
      { id: "2", domain_id: "dom-6a2", label: "2: Écrite", order_index: 2 },
      { id: "3", domain_id: "dom-6a2", label: "3: Pratique", order_index: 3 },
      { id: "4", domain_id: "dom-6a2", label: "4: Pratique", order_index: 4 },
      { id: "5", domain_id: "dom-6a2", label: "5: Savoir-être", order_index: 5 },
    ];

    const result = deduplicatePrimarySubEvaluations(input);
    assert.deepEqual(
      result.map((r) => r.id),
      ["1", "2", "3", "5"]
    );
  });

  it("conserve l'unique 'Pratique' de chaque domaine distinct", () => {
    const input = [
      { id: "a", domain_id: "dom-6b", label: "3: Pratique", order_index: 3 },
      { id: "b", domain_id: "dom-6a2", label: "3: Pratique", order_index: 3 },
      { id: "c", domain_id: "dom-6a2", label: "3: Pratique", order_index: 4 },
    ];

    const result = deduplicatePrimarySubEvaluations(input);
    assert.deepEqual(
      result.map((r) => r.id),
      ["a", "b"]
    );
  });
});

describe("Calcul trimestriel APC Primaire (moyenne des 3 mois)", () => {
  it("divise la somme des 3 mois par 3 pour chaque critère", () => {
    const subIds = ["orale", "ecrite", "savoir"];
    const grades = [
      // Mois 1 : 17 + 14 + 5 = 36
      { sub_evaluation_id: "orale", primary_evaluation_id: "m1", score: 17 },
      { sub_evaluation_id: "ecrite", primary_evaluation_id: "m1", score: 14 },
      { sub_evaluation_id: "savoir", primary_evaluation_id: "m1", score: 5 },
      // Mois 2 : 17 + 13 + 4 = 34
      { sub_evaluation_id: "orale", primary_evaluation_id: "m2", score: 17 },
      { sub_evaluation_id: "ecrite", primary_evaluation_id: "m2", score: 13 },
      { sub_evaluation_id: "savoir", primary_evaluation_id: "m2", score: 4 },
      // Mois 3 : 15 + 14 + 5 = 34
      { sub_evaluation_id: "orale", primary_evaluation_id: "m3", score: 15 },
      { sub_evaluation_id: "ecrite", primary_evaluation_id: "m3", score: 14 },
      { sub_evaluation_id: "savoir", primary_evaluation_id: "m3", score: 5 },
    ];

    const score = calculatePrimaryDomainScore(subIds, grades);
    // (17+17+15)/3 + (14+13+14)/3 + (5+4+5)/3 = 16.3333 + 13.6666 + 4.6666 = 34.6666...
    assert.ok(score !== null);
    assert.ok(Math.abs(score - (36 + 34 + 34) / 3) < 0.0001);
  });

  it("divise uniquement par le nombre de mois évalués (ex: 2 mois sur 3)", () => {
    const subIds = ["orale", "ecrite"];
    const grades = [
      { sub_evaluation_id: "orale", primary_evaluation_id: "m1", score: 16 },
      { sub_evaluation_id: "ecrite", primary_evaluation_id: "m1", score: 12 },
      { sub_evaluation_id: "orale", primary_evaluation_id: "m2", score: 18 },
      { sub_evaluation_id: "ecrite", primary_evaluation_id: "m2", score: 14 },
    ];

    const score = calculatePrimaryDomainScore(subIds, grades);
    assert.equal(score, 17 + 13);
  });

  it("retourne null si aucune note n'est saisie", () => {
    assert.equal(calculatePrimaryDomainScore(["orale"], []), null);
  });
});
