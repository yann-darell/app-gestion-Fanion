import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deduplicatePrimarySubEvaluations } from "../gradeCalculations";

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
