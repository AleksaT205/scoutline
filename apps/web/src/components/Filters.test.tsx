import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Filters, applyFilters, freshFilters, type FilterState } from "./Filters";
import { lead } from "../test/leads";

const LEADS = [
  lead({ id: "t1", leadType: "tender", score: 90, budgetEur: 50_000 }),
  lead({ id: "t2", leadType: "tender", score: 80, budgetEur: 2_000 }),
  lead({ id: "p1", leadType: "project", score: 70, budgetEur: 30_000, status: "won" }),
  lead({ id: "h1", leadType: "hiring_signal", score: 85 }),
];
function Harness() {
  const [f, setF] = useState<FilterState>(() => freshFilters());
  return <Filters value={f} onChange={setF} all={LEADS} shown={applyFilters(LEADS, f).length} />;
}
// Broj rezultata je složen iz više delova („2“ + „ leads“), pa se čita cela oznaka
const count = () => document.querySelector("[aria-live=polite]")?.textContent;
const openPanel = () => (fireEvent.click(screen.getByRole("button", { name: /All filters/ })), screen.getByRole("dialog", { name: "Filters" }));

describe("Leads filter bar", () => {
  it("shows Work for chips with counts and the number of matching leads", () => {
    render(<Harness />);
    expect(screen.getAllByRole("button", { name: /Company\s*3/ })[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("button", { name: /Job ads\s*1/ })[0]!.getAttribute("aria-pressed")).toBe("false");
    expect(count()).toBe("2 leads");
  });
  it("switching job ads on changes the result and offers a reset", () => {
    render(<Harness />);
    fireEvent.click(screen.getAllByRole("button", { name: /Job ads/ })[0]!);
    expect(count()).toBe("3 leads");
    fireEvent.click(screen.getByRole("button", { name: /Reset filters/ }));
    expect(count()).toBe("2 leads");
  });
  it("the panel groups every filter and each choice shows up as a removable pill", () => {
    render(<Harness />);
    const panel = openPanel();
    for (const group of ["Work for", "Type", "Status", "Country", "Market", "Score", "Budget", "Posted", "Deadline", "Service", "Industry", "Source"]) expect(within(panel).getByRole("heading", { name: group })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "€20k+" }));
    expect(count()).toBe("1 lead");
    const pill = screen.getByTitle("Remove this filter");
    expect(pill.textContent).toContain("Budget €20k+");
    fireEvent.click(pill);
    expect(count()).toBe("2 leads");
  });
  it("status and country are chosen in the panel", () => {
    render(<Harness />);
    const panel = openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Won" }));
    expect(count()).toBe("1 lead");
    fireEvent.click(within(panel).getByRole("button", { name: "All" , pressed: false }));
    fireEvent.click(within(panel).getByRole("option", { name: /Germany/ }));
    expect(screen.getAllByTitle("Remove this filter").some((p) => p.textContent?.includes("Germany"))).toBe(true);
  });
  it("the panel closes with its button and with Escape", () => {
    render(<Harness />);
    openPanel();
    fireEvent.click(screen.getByRole("button", { name: /^Show/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
    openPanel();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
