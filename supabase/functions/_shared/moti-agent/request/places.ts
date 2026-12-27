import { fold } from "./text.ts";

const towns = new Set(
  `timisoara dumbravita giroc ghiroda mosnita sag chisoda lugoj arad resita caransebes deva hunedoara petrosani
  straja semenic crivaia valiug parang ranca retezat sinaia busteni predeal azuga brasov bran moeciu rasnov
  paltinis sibiu cisnadioara arieseni garda vartop oradea cluj floresti bistrita borsa vatra dornei toplita
  sovata praid cavnic mamaia constanta eforie costinesti vama bucuresti
  craiova pitesti ploiesti iasi suceava bacau piatra baia herculane moneasa surduc buzias recas jimbolia
  sadova faget gataia deta ciacova sannicolau remetea sacalaz utvin becicherecu bocsa anina
  baziasi orsova eselnita dubova garana brebu campulung comarnic breaza valenii
  targoviste aiud sebes zlatna abrud campeni medias sighisoara fagaras codlea sacele zarnesti
  covasna gheorgheni tusnad borsec odorheiu reghin sovata zalau carei negresti
  sighetu viseu botosani falticeni onesti comanesti focsani galati braila tulcea sulina
  navodari techirghiol mangalia calarasi giurgiu slobozia urziceni slatina caracal
  voineasa slanic durau`.split(/\s+/).map(fold),
);
const pairs = new Set([
  "poiana brasov",
  "baile herculane",
  "vama veche",
  "vatra dornei",
  "gura raului",
  "piatra neamt",
  "cluj-napoca",
  "muntii apuseni",
  "muntele mic",
  "eforie nord",
  "eforie sud",
]);
export const isTown = (text: string) => {
  const plain = fold(text).trim();
  return towns.has(plain) || pairs.has(plain);
};
