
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
            return { meta: { changes: 0 } };
          }

          const [firstValue, secondValue] = this.values;

          const actualCostUsd = isSettlement
            ? firstValue
            : null;

          const requestKey = isSettlement
            ? secondValue
            : firstValue;

          const matchingReservations =
            reservations.get(requestKey) ?? [];

          let changes = 0;

          for (const reservation of matchingReservations) {
            if (reservation.status !== "reserved") {
              continue;
            }

            if (isSettlement) {
              reservation.actualCostUsd = actualCostUsd;
              reservation.status = "completed";
            } else {
              reservation.status = "released";
            }

            changes += 1;
          }

          return {
            meta: { changes }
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

function addReservation(
  db,
  requestKey,
  budgetId,
  status = "reserved"
) {
  if (!db.reservations.has(requestKey)) {
    db.reservations.set(requestKey, []);
  }

  db.reservations.get(requestKey).push({
    budgetId,
    status,
    actualCostUsd: null
  });
}

test(
  "allows a reservation to be settled only once",
  async () => {
    const db = createDatabase();

    addReservation(
      db,
      "settlement-once-001",
      1
    );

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

    const reservation =
      db.reservations.get("settlement-once-001")[0];

    assert.equal(reservation.actualCostUsd, 0.04);
    assert.equal(reservation.status, "completed");
  }
);

test(
  "does not release a reservation after successful settlement",
  async () => {
    const db = createDatabase();

    addReservation(
      db,
      "settlement-release-001",
      1
    );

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

    const reservation =
      db.reservations.get("settlement-release-001")[0];

    assert.equal(reservation.status, "completed");
    assert.equal(reservation.actualCostUsd, 0.025);
  }
);

test(
  "does not settle a reservation after it has been released",
  async () => {
    const db = createDatabase();

    addReservation(
      db,
      "released-settlement-001",
      1,
      "released"
    );

    const result = await completeAIBudgetReservation({
      db,
      requestKey: "released-settlement-001",
      actualCostUsd: 0.03
    });

    assert.equal(result.settled, false);
    assert.equal(result.updated, 0);

    const reservation =
      db.reservations.get("released-settlement-001")[0];

    assert.equal(reservation.status, "released");
    assert.equal(reservation.actualCostUsd, null);
  }
);

test(
  "settles all budget reservations belonging to the same request",
  async () => {
    const db = createDatabase();

    const requestKey = "multi-budget-settlement-001";

    addReservation(db, requestKey, 1);
    addReservation(db, requestKey, 2);
    addReservation(db, requestKey, 3);

    addReservation(
      db,
      "unrelated-request-001",
      4
    );

    const result = await completeAIBudgetReservation({
      db,
      requestKey,
      actualCostUsd: 0.075
    });

    assert.equal(result.settled, true);
    assert.equal(result.updated, 3);
    assert.equal(result.actualCostUsd, 0.075);

    const matchingReservations =
      db.reservations.get(requestKey);

    assert.equal(matchingReservations.length, 3);

    for (const reservation of matchingReservations) {
      assert.equal(reservation.status, "completed");
      assert.equal(reservation.actualCostUsd, 0.075);
    }

    const unrelatedReservation =
      db.reservations.get("unrelated-request-001")[0];

    assert.equal(unrelatedReservation.status, "reserved");
    assert.equal(unrelatedReservation.actualCostUsd, null);

    const secondAttempt = await completeAIBudgetReservation({
      db,
      requestKey,
      actualCostUsd: 0.12
    });

    assert.equal(secondAttempt.settled, false);
    assert.equal(secondAttempt.updated, 0);

    for (const reservation of matchingReservations) {
      assert.equal(reservation.actualCostUsd, 0.075);
    }
  }
);

console.log(
  "Budget reservation settlement idempotency tests completed."
);
