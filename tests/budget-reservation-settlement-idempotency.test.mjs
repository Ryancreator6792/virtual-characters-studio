
import test from "node:test";
import assert from "node:assert/strict";

import {
  completeAIBudgetReservation,
  releaseAIBudgetReservation
} from "../src/ai/budget-manager.js";

function createDatabase() {
  const reservations = new Map();
  const calls = [];

  const db = {
    reservations,
    calls,

    prepare(sql) {
      const statement = {
        sql,
        values: [],

        bind(...values) {
          this.values = values;
          return this;
        },

        async run() {
          calls.push({
            sql,
            values: this.values
          });

          const isSettlement =
            sql.includes("status = 'completed'");

          const isRelease =
            sql.includes("status = 'released'");

          if (!isSettlement && !isRelease) {
            return {
              meta: { changes: 0 }
            };
          }

          const [firstValue, secondValue] = this.values;

          const requestKey = isSettlement
            ? secondValue
            : firstValue;

          const reservation = reservations.get(requestKey);

          if (!reservation || reservation.status !== "reserved") {
            return {
              meta: { changes: 0 }
            };
          }

          if (isSettlement) {
            reservation.actualCostUsd = firstValue;
            reservation.status = "completed";
          } else {
            reservation.status = "released";
          }

          return {
            meta: { changes: 1 }
          };
        }
      };

      return statement;
    },

    async batch() {
      return [];
    }
  };

  return db;
}

test(
  "allows a reservation to be settled only once",
  async () => {
    const db = createDatabase();

    db.reservations.set("settlement-once-001", {
      status: "reserved",
      actualCostUsd: null
    });

    const first = await completeAIBudgetReservation({
      db,
      requestKey: "settlement-once-001",
      actualCostUsd: 0.04
    });

    const second = await completeAIBudgetReservation({
      db,
      requestKey: "settlement-once-001",
      actualCostUsd: 0.09
    });

    assert.equal(first.settled, true);
    assert.equal(first.updated, 1);

    assert.equal(second.settled, false);
    assert.equal(second.updated, 0);

    assert.equal(
      db.reservations.get("settlement-once-001").actualCostUsd,
      0.04
    );

    assert.equal(
      db.reservations.get("settlement-once-001").status,
      "completed"
    );
  }
);

test(
  "does not release a reservation after successful settlement",
  async () => {
    const db = createDatabase();

    db.reservations.set("settlement-release-001", {
      status: "reserved",
      actualCostUsd: null
    });

    const settlement = await completeAIBudgetReservation({
      db,
      requestKey: "settlement-release-001",
      actualCostUsd: 0.025
    });

    const release = await releaseAIBudgetReservation({
      db,
      requestKey: "settlement-release-001"
    });

    assert.equal(settlement.settled, true);
    assert.equal(release.success, false);
    assert.equal(release.released, 0);

    assert.equal(
      db.reservations.get("settlement-release-001").status,
      "completed"
    );

    assert.equal(
      db.reservations.get("settlement-release-001").actualCostUsd,
      0.025
    );
  }
);

test(
  "does not settle a reservation after it has been released",
  async () => {
    const db = createDatabase();

    db.reservations.set("released-settlement-001", {
      status: "released",
      actualCostUsd: null
    });

    const result = await completeAIBudgetReservation({
      db,
      requestKey: "released-settlement-001",
      actualCostUsd: 0.03
    });

    assert.equal(result.settled, false);
    assert.equal(result.updated, 0);

    assert.equal(
      db.reservations.get("released-settlement-001").status,
      "released"
    );

    assert.equal(
      db.reservations.get("released-settlement-001").actualCostUsd,
      null
    );
  }
);

console.log(
  "Budget reservation settlement idempotency tests completed."
);
