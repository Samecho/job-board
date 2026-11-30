import { describe, expect, it } from "vitest";
import { COMPANY_CATALOG } from "./catalog";
import { internHiringStatus } from "../lib/internHiring";
import { getSoftwareHiringLocations, matchesLocationFilter } from "../lib/locationFilter";

describe("company catalog integrity", () => {
  it("keeps company IDs and names unique", () => {
    for (const values of [
      COMPANY_CATALOG.map(company => String(company.id)),
      COMPANY_CATALOG.map(company => company.name.toLowerCase()),
    ]) {
      expect(new Set(values).size).toBe(values.length);
    }
  });

  it("does not add duplicate domains", () => {
    const added = COMPANY_CATALOG.filter(company => company.id >= 10001);
    for (const company of added) {
      expect(COMPANY_CATALOG.filter(item => item.domain.toLowerCase() === company.domain.toLowerCase())).toHaveLength(1);
    }
  });

  it("retains existing company IDs and appends the new companies", () => {
    const ids = new Map(COMPANY_CATALOG.map(company => [company.name, company.id]));
    expect(ids.get("Amazon")).toBe(52);
    expect(ids.get("Ericsson")).toBe(168);
    expect(ids.get("Workday")).toBe(124);
    expect(ids.get("Altera")).toBe(10001);
    expect(ids.get("Genetec")).toBe(10002);
    expect(ids.get("Everpure")).toBe(338);
    expect(COMPANY_CATALOG.find(company => company.id === 338)?.aliases).toContain("Pure Storage");
  });

  it("keeps technical tier anchors separate from internship hiring", () => {
    const byName = new Map(COMPANY_CATALOG.map(company => [company.name, company]));
    for (const name of ["Amazon", "Apple", "Microsoft"]) expect(byName.get(name)?.tier).toBe("S");
    for (const name of ["Shopify", "Qualcomm", "AMD"]) expect(byName.get(name)?.tier).toBe("A+");
    expect(internHiringStatus(byName.get("Red Hat")!)).toBe("regular");
    expect(internHiringStatus(byName.get("Cohere")!)).toBe("documented");
    expect(internHiringStatus(byName.get("SSI")!)).toBe("unverified");
    for (const company of COMPANY_CATALOG) {
      if (company.internship_evidence) expect(company.internship_evidence).toMatch(/^https:\/\//);
    }
  });

  it.each([
    ["Genesys", "A", "Toronto", "documented"],
    ["Tecsys", "B", "Montreal", "regular"],
    ["Dawson Partners", "B", "Toronto", "documented"],
    ["Canadian National Railway", "B", "Montreal", "regular"],
  ])("catalogs %s with a tier and a separately sourced Canadian software hiring city", (name, tier, city, status) => {
    const company = COMPANY_CATALOG.find(item => item.name === name)!;
    expect(company.tier).toBe(tier);
    expect(internHiringStatus(company)).toBe(status);
    const locations = getSoftwareHiringLocations(company).map(({ city, country }) => ({ city, country }));
    expect(locations).toEqual([{ city, country: "Canada" }]);
    expect(matchesLocationFilter(company, city)).toBe(true);
    expect(matchesLocationFilter(company, "Canada")).toBe(true);
  });

  it("uses secure matching career and default links for added companies", () => {
    for (const company of COMPANY_CATALOG.filter(item => item.id >= 10001)) {
      expect(company.career_url).toMatch(/^https:\/\//);
      expect(company.link).toBe(company.career_url);
    }
  });

  it.each([
    ["CTGT", "B", ["San Francisco"]],
    ["Circleback", "B", ["San Francisco"]],
    ["Pylon", "B+", ["San Francisco"]],
    ["Viam", "B+", ["New York"]],
    ["Patreon", "B+", ["San Francisco", "New York"]],
    ["Quadrillion", "B", ["New York"]],
    ["Whatnot", "A", ["San Francisco","New York"]],
    ["Semgrep", "B+", ["San Francisco"]],
    ["C3 AI", "B+", ["Redwood City"]],
    ["Simbe Robotics", "B", ["Burlingame"]],
    ["Amperity", "B+", ["Seattle"]],
    ["Cyvl", "B", ["Boston","Somerville"]],
    ["ZipRecruiter", "B+", ["Santa Monica"]],
    ["SingleStore", "B+", ["San Francisco", "Seattle"]],
  ] as const)("catalogs %s with documented U.S. software hiring sites", (name, tier, cities) => {
    const company = COMPANY_CATALOG.find(item => item.name === name)!;
    expect(company.tier).toBe(tier);
    expect(internHiringStatus(company)).toBe("documented");
    expect(getSoftwareHiringLocations(company).map(site => site.city)).toEqual(cities);
    expect(matchesLocationFilter(company, "United States")).toBe(true);
    expect(matchesLocationFilter(company, "Canada")).toBe(false);
  });

  it("does not infer an internship program from Simplify's full-time software hiring", () => {
    const company = COMPANY_CATALOG.find(item => item.name === "Simplify")!;
    expect(company.tier).toBe("B");
    expect(internHiringStatus(company)).toBe("unverified");
    expect(getSoftwareHiringLocations(company).map(site => site.city)).toEqual(["San Francisco"]);
  });
});
