export type Livery = {
  name: string;
  short: string;
  fuselage: string;
  tail: string;
};

const LIVERIES: Record<string, Livery> = {
  ETD: { name: "Etihad Airways", short: "Etihad", fuselage: "#f6f1e6", tail: "#8a4032" },
  UAE: { name: "Emirates", short: "Emirates", fuselage: "#fbfbfb", tail: "#c8102e" },
  FDB: { name: "flydubai", short: "flydubai", fuselage: "#f7f5f2", tail: "#e87722" },
  QTR: { name: "Qatar Airways", short: "Qatar", fuselage: "#f7f4f2", tail: "#6b1236" },
  SVA: { name: "Saudia", short: "Saudia", fuselage: "#f7f7f5", tail: "#0d6b4c" },
  GFA: { name: "Gulf Air", short: "Gulf Air", fuselage: "#f6f3ea", tail: "#8d1d3f" },
  OMA: { name: "Oman Air", short: "Oman Air", fuselage: "#f7f6f3", tail: "#b08a2e" },
  KAC: { name: "Kuwait Airways", short: "Kuwait", fuselage: "#f7f7f7", tail: "#0e4d8b" },
  RJA: { name: "Royal Jordanian", short: "Royal Jordanian", fuselage: "#f6f5f2", tail: "#6b2a22" },
  MEA: { name: "Middle East Airlines", short: "MEA", fuselage: "#f7f7f7", tail: "#c45c26" },
  MSR: { name: "EgyptAir", short: "EgyptAir", fuselage: "#f7f7f7", tail: "#1d4e89" },
  ETH: { name: "Ethiopian", short: "Ethiopian", fuselage: "#f7f6f2", tail: "#1f6b3a" },
  THY: { name: "Turkish Airlines", short: "Turkish", fuselage: "#f7f7f7", tail: "#c8102e" },
  PGT: { name: "Pegasus", short: "Pegasus", fuselage: "#f7f7f7", tail: "#e0b000" },
  AIC: { name: "Air India", short: "Air India", fuselage: "#f7f4ef", tail: "#d4531e" },
  AXB: { name: "Air India Express", short: "Air India Express", fuselage: "#f7f7f7", tail: "#e85d04" },
  IGO: { name: "IndiGo", short: "IndiGo", fuselage: "#f4f7fb", tail: "#1b2f6b" },
  SEJ: { name: "SpiceJet", short: "SpiceJet", fuselage: "#f7f7f7", tail: "#d12a2a" },
  ABY: { name: "Air Arabia", short: "Air Arabia", fuselage: "#f7f7f7", tail: "#e10600" },
  ADY: { name: "Air Arabia Abu Dhabi", short: "Air Arabia", fuselage: "#f7f7f7", tail: "#e10600" },
  WZZ: { name: "Wizz Air", short: "Wizz", fuselage: "#f7f7f7", tail: "#c6007e" },
  WAZ: { name: "Wizz Air Abu Dhabi", short: "Wizz", fuselage: "#f7f7f7", tail: "#c6007e" },
  JZR: { name: "Jazeera Airways", short: "Jazeera", fuselage: "#f7f7f7", tail: "#1f4e9b" },
  PIA: { name: "Pakistan International", short: "PIA", fuselage: "#f6f6f4", tail: "#0b6b3a" },
  IRA: { name: "Iran Air", short: "Iran Air", fuselage: "#f7f7f7", tail: "#1a4f8b" },
  AHY: { name: "Azerbaijan Airlines", short: "AZAL", fuselage: "#f7f7f7", tail: "#0e4f8a" },
  DLH: { name: "Lufthansa", short: "Lufthansa", fuselage: "#f7f7f7", tail: "#05164d" },
  EWG: { name: "Eurowings", short: "Eurowings", fuselage: "#f7f7f7", tail: "#e2001a" },
  CFG: { name: "Condor", short: "Condor", fuselage: "#f7f7f7", tail: "#f5c518" },
  BAW: { name: "British Airways", short: "British Airways", fuselage: "#f7f7f7", tail: "#1b3a6b" },
  VIR: { name: "Virgin Atlantic", short: "Virgin", fuselage: "#f7f7f7", tail: "#e10a17" },
  AFR: { name: "Air France", short: "Air France", fuselage: "#f7f7f7", tail: "#002157" },
  KLM: { name: "KLM", short: "KLM", fuselage: "#f7f7f7", tail: "#00a1de" },
  SIA: { name: "Singapore Airlines", short: "Singapore", fuselage: "#f7f7f7", tail: "#1a2744" },
  MAS: { name: "Malaysia Airlines", short: "Malaysia", fuselage: "#f7f7f7", tail: "#0e2f6b" },
  CPA: { name: "Cathay Pacific", short: "Cathay", fuselage: "#f7f7f7", tail: "#006564" },
  CES: { name: "China Eastern", short: "China Eastern", fuselage: "#f7f7f7", tail: "#c8102e" },
  CCA: { name: "Air China", short: "Air China", fuselage: "#f7f7f7", tail: "#e4002b" },
  CSN: { name: "China Southern", short: "China Southern", fuselage: "#f7f7f7", tail: "#0033a0" },
  CAL: { name: "China Airlines", short: "China Airlines", fuselage: "#f7f7f7", tail: "#ee1c25" },
  EVA: { name: "EVA Air", short: "EVA", fuselage: "#f7f7f7", tail: "#ed6d00" },
  ANA: { name: "All Nippon", short: "ANA", fuselage: "#f7f7f7", tail: "#1a4f9c" },
  JAL: { name: "Japan Airlines", short: "JAL", fuselage: "#f7f7f7", tail: "#c8102e" },
  KAL: { name: "Korean Air", short: "Korean", fuselage: "#f7f7f7", tail: "#1a4f9c" },
  AAR: { name: "Asiana", short: "Asiana", fuselage: "#f7f7f7", tail: "#e4002b" },
  UAL: { name: "United", short: "United", fuselage: "#f7f7f7", tail: "#002244" },
  AAL: { name: "American", short: "American", fuselage: "#f7f7f7", tail: "#c8102e" },
  DAL: { name: "Delta", short: "Delta", fuselage: "#f7f7f7", tail: "#003366" },
  ACA: { name: "Air Canada", short: "Air Canada", fuselage: "#f7f7f7", tail: "#e4002b" },
  QFA: { name: "Qantas", short: "Qantas", fuselage: "#f7f7f7", tail: "#e0001a" },
  ANZ: { name: "Air New Zealand", short: "Air New Zealand", fuselage: "#f7f7f7", tail: "#001f5b" },
  FIN: { name: "Finnair", short: "Finnair", fuselage: "#f7f7f7", tail: "#0b1f5b" },
  SAS: { name: "SAS", short: "SAS", fuselage: "#f7f7f7", tail: "#0033a0" },
  SWR: { name: "Swiss", short: "Swiss", fuselage: "#f7f7f7", tail: "#d31216" },
  AUA: { name: "Austrian", short: "Austrian", fuselage: "#f7f7f7", tail: "#e4002b" },
  IBE: { name: "Iberia", short: "Iberia", fuselage: "#f7f7f7", tail: "#d7192d" },
  TAP: { name: "TAP Air Portugal", short: "TAP", fuselage: "#f7f7f7", tail: "#e2231a" },
  AEE: { name: "Aegean", short: "Aegean", fuselage: "#f7f7f7", tail: "#002e6d" },
  ITY: { name: "ITA Airways", short: "ITA", fuselage: "#f7f7f7", tail: "#0b3d2e" },
  EZY: { name: "easyJet", short: "easyJet", fuselage: "#f7f7f7", tail: "#ff6600" },
  RYR: { name: "Ryanair", short: "Ryanair", fuselage: "#f4f7fb", tail: "#073590" },
  NOS: { name: "Neos", short: "Neos", fuselage: "#f7f7f7", tail: "#1f4e9b" },
  TUI: { name: "TUI", short: "TUI", fuselage: "#f7f7f7", tail: "#d40e14" },
  LOT: { name: "LOT", short: "LOT", fuselage: "#f7f7f7", tail: "#0033a0" },
  AFL: { name: "Aeroflot", short: "Aeroflot", fuselage: "#f7f7f7", tail: "#0033a0" },
  BEL: { name: "Brussels Airlines", short: "Brussels", fuselage: "#f7f7f7", tail: "#e4002b" },
  KMI: { name: "K-Mile Asia", short: "K-Mile", fuselage: "#f4f4f4", tail: "#1f4d3a" },
  BOX: { name: "AeroLogic", short: "AeroLogic", fuselage: "#f4f4f4", tail: "#1c3f6e" },
};

export function liveryFor(callsign: string): Livery {
  const prefix = callsign.trim().toUpperCase().slice(0, 3);
  const known = LIVERIES[prefix];
  if (known) return known;
  let hash = 0;
  for (const char of prefix || "?") hash = (hash * 33 + char.charCodeAt(0)) % 360;
  return {
    name: prefix || "Unknown operator",
    short: prefix || "Flight",
    fuselage: "#f4f1ea",
    tail: `hsl(${hash} 42% 32%)`,
  };
}

/** Our own livery table beats the route database, which mislabels some operators. */
export function operatorName(callsign: string, fromRoute: string | null | undefined) {
  const prefix = callsign.trim().toUpperCase().slice(0, 3);
  return LIVERIES[prefix]?.name ?? fromRoute ?? liveryFor(callsign).name;
}

export function flightTitle(callsign: string) {
  const cleaned = callsign.trim().toUpperCase();
  const livery = liveryFor(cleaned);
  const match = cleaned.match(/^[A-Z]{3}(\d{1,4}[A-Z]?)$/);
  if (match && livery.short !== cleaned.slice(0, 3)) {
    return `${livery.short} ${match[1]}`;
  }
  return cleaned || "Aircraft";
}
