const first = new Set(
  `ada adela adelina adi adina adnana adrian adriana aida albert alec alex alexa
  alexandra alexandru alice alin alina alis alisa allen amalia amelia ana anabela
  anastasia anca anda andra andrada andree andreea andrei andreia andru andy angela
  angelica anghel ania anisia anita anna anne anton antonia antonio ariana arina
  aron arsenie artur aura aurel aurelia aurica aurora axinte beatrice bebe benjamin
  bianca bogdan bogdana brandusa brigitta calin camelia carina carla carmen carol
  carolina casandra casian catalin catalina catinca cezar cezara chris ciprian
  clara clarisa claudia claudiu codrin codrut codruta constantin cora corina
  cornel cornelia cosmin cosmina costel costi costica costin crenguta crina
  cristea cristi cristian cristiana cristina dacian daciana damian dan dana
  daniel daniela darian daria darius dariana david daiana debora decebal delia
  denis denisa diana dimitrie dinu doina dominic dora dorel dorian doriana dorin
  dorina doru dragos draga dumitra dumitru ecaterina edi eduard eduarda edward
  elena eleonora elisa elisabeta eliza ema emanuel emanuela emil emilia emilian
  emma eric erica erik ernest estera eugen eugenia eusebiu eva evelin evelina
  fabian fabiana fanel felicia felix filip filipa flavia flavian flavius florea
  florentin florentina florian floriana florica florin florina gabi gabriel
  gabriela gelu genoveva george georgeta georgi georgia georgiana gheorghe
  gheorghita ghita gica gigi giulia grigore hana henri horatiu horia iacob ianis
  ianos iasmina ileana ilarion ilie ilinca ina ioan ioana ion ionel ionela ionica
  ionut iosif irina iris isabela iulia iulian iuliana iuliu iulius ivan izabela
  jan jana jean jeni jessica kevin larisa laura laurentia laurentiu lavinia
  laviniu leon leonard leontin lia liana lidia lili liliana livia liviu loredana
  lorena lorin luca lucia lucian luciana lucica ludovic luiza madalin madalina
  magda magdalena maia malina malvina manuel manuela mara marc marcel marcela
  marci marcu marga margareta maria marian mariana maricica marilena marin marina
  marinela mario marioara marius marta martin martina marty martu matei mateo
  mati matias matilda matti mathias maya melania melisa mia mihaela mihai mihail
  mihaita mihnea mircea mirela mirel miron miruna mitica mona monica monika nadia
  narcis narcisa natalia natasa nelu nicola nicolae nicole nicoleta nicu nicusor
  nina noemi nora norbert norica oana octav octavian octavia olga olimpiu olivia
  oliver olivian otilia ovidiu pamela patricia patric patrick paul paula pavel
  petra petre petrica petronela petru petrut pompiliu rada radu raluca ramona
  rares raul razvan rebeca rebecca remus renata ricardo richard robert roberta
  robin roman romeo romina rodica roxana rozalia ruben ruxandra sabin sabina
  sabrina samuel sanda sandra sandu sara sarah saveta sava sebastian selena sergiu
  severin sidonia silvia silviu simina simion simon simona sofia sofi sonia sorin
  sorina stan stanca stefan stefania stefi stela stelian steliana svetlana tabita
  tania teo teodor teodora teofana teofil tiberiu tina toma toni traian tudor
  tudora tudorel valentin valentina valeria valeriu vali vasile vasilica vera
  veronica vicentiu victor victoria vili violeta viorel viorela viorica virgil
  virginia vlad vladimir vladut voicu yasmin yasmina zaharia zamfir zoe zoltan
  albu ardelean barbu bucur ceausu cojocaru croitoru dobre groza iordache lazar
  lungu manole marchis mocan mocanu moldovan munteanu neagu negru nistor oprea
  pop popa rotaru rusu stoica stroe toader tomi ungureanu voda`
    .split(/\s+/).filter(Boolean),
);
const surname = /^[a-z]{2,}(?:escu|eanu|oiu|enco|ovici)$/;

export function possibleName(word: string) {
  return first.has(word) || surname.test(word) ||
    [word.replace(/ului$/, ""), word.replace(/u?lui$/, "u")]
      .some((base) => base !== word && first.has(base)) ||
    /ei$/.test(word) && first.has(word.slice(0, -2) + "a") ||
    /iei$/.test(word) && first.has(word.slice(0, -1) + "a");
}
