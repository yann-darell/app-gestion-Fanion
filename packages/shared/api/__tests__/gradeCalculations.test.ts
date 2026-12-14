import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getSubjectAppreciation } from "../gradeCalculations";

describe("Barème officiel des appréciations par matière", () => {
  it("retourne NC pour null, undefined ou NaN", () => {
    assert.equal(getSubjectAppreciation(null), "NC");
    assert.equal(getSubjectAppreciation(undefined), "NC");
    assert.equal(getSubjectAppreciation(NaN), "NC");
  });

  it("retourne Non acquis pour 0 à 10 inclus", () => {
    assert.equal(getSubjectAppreciation(0), "Non acquis");
    assert.equal(getSubjectAppreciation(5.5), "Non acquis");
    assert.equal(getSubjectAppreciation(10), "Non acquis");
  });

  it("retourne En cours d'acquisition pour 10,01 à 14,99", () => {
    assert.equal(getSubjectAppreciation(10.01), "En cours d'acquisition");
    assert.equal(getSubjectAppreciation(12.5), "En cours d'acquisition");
    assert.equal(getSubjectAppreciation(14.99), "En cours d'acquisition");
  });

  it("retourne Acquis pour 15 à 18 inclus", () => {
    assert.equal(getSubjectAppreciation(15), "Acquis");
    assert.equal(getSubjectAppreciation(16.75), "Acquis");
    assert.equal(getSubjectAppreciation(18), "Acquis");
  });

  it("retourne Expert pour 18,01 à 20", () => {
    assert.equal(getSubjectAppreciation(18.01), "Expert");
    assert.equal(getSubjectAppreciation(19.5), "Expert");
    assert.equal(getSubjectAppreciation(20), "Expert");
  });
});
