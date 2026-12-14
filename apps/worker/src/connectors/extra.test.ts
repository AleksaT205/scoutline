import { describe, expect, it } from "vitest";
import { codeurBudget } from "./extra.js";

describe("Codeur.com budget", () => {
  it("turns the budget band into a euro estimate", () => {
    expect(codeurBudget("<p>Budget : Moins de 500 € - Catégories : WordPress</p>")).toEqual({ label: "Moins de 500 €", eur: 300 });
    expect(codeurBudget("<p>Budget : 500 € à 1 000 € - Catégories : API</p>").eur).toBe(750);
    expect(codeurBudget("<p>Budget : 1 000 € à 10 000 € - Catégories : SaaS</p>").eur).toBe(5500);
    expect(codeurBudget("<p>Budget : 10 000 € et plus - Catégories : SaaS</p>").eur).toBe(10000);
    expect(codeurBudget("<p>Budget : À définir - Catégories : SaaS</p>").eur).toBeNull();
  });
});
