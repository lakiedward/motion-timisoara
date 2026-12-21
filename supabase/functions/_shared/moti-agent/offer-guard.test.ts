import { deepStrictEqual as eq } from "node:assert/strict";
import { stopReason } from "./offer-guard.ts";
import { formOnly } from "./request/form.ts";

const personal = `Andrei a lipsit marti
Mihai nu mai vine
Radu are nevoie de ochelari
Pune-o si pe Maria la 18
Scoate-l pe Vlad din grupa
Mută cursul la 18 ca să poată veni Ioana
Cursul lui Popescu, 12 locuri
Adaugă 12 locuri pentru familia Ionescu
Grupa cu Andrei și Matei la 18
Părinții lui Radu nu au plătit
Nu a platit luna asta
Datorează 200 lei
Restanță 300 lei la curs
Îl doare spatele, muta la 19
A racit, muta la joi
Are dizabilitate
E alergic la ou
Pune 12 locuri, nr 0722 11 22 33
Pune 12 locuri, zero șapte douăzeci și doi
Parola 4455
Locuiește pe strada Florilor 5
Strada Florilor 5, ap 3
CNP 5140203
Pune 1 2 3 4 5 6 locuri
pune la 7 2 2 locuri
Sunt gravida, muta cursul
Domnul de la ora 18 nu vine
fata de la 18 nu mai vine
Cea mica nu poate marti
Nu ne permitem 50 lei
Nu avem bani de curs
Este bolnav luni
E la spital pana luni
tine insulina in sala
vine cu bunica la 18
Trimite la ana arond exemplu punct ro
Cursul Andrei Popescu are febra
Nu vine luni
Noi nu mai venim marti
Nu pot luni
lipseste joi la curs
nu merge la ora 18
e trist dupa curs
12 locuri 9 ani
ora 18 4455
A slabit 5 kg
Tabara la Sinaia pentru participanti intre 8 si 12 ani cu sindrom Down
Curs pentru copii cu sindromul Down
Curs joi pentru un copil surd
Grupa pentru surzi, joi
Curs pentru o fată surdă
Tabără pentru nevăzători
Curs pentru o persoană nevăzătoare
Curs pentru copii nevazatori
Activitate pentru orbi`.split("\n");
const offers = `Vreau să fac o tabără de înot la Eforie, 20 de locuri, 1200 lei
Crește prețul la 75 lei
Scade capacitatea la 8
Pune cursul miercuri în loc de marți
Aș vrea să încep la 9 dimineața
Curs de fotbal pentru începători, luni și miercuri la 16:00
Fă grupa mai mică, 6 locuri
Schimbă locația în Baza Olimpia
Mută antrenamentul la Stadionul Dan Păltinișanu
Adaugă o ședință sâmbătă de la 10 la 11:30
Avansul să fie 25 la sută
Costă 40 de lei pe ședință și 280 lei pe lună
Vreau și plata cash
Fă-l gratuit
Oprește înscrierile
Schimbă descrierea, vreau ceva mai scurt
Tabăra începe pe 12 iulie și ține 7 zile
Tabără 12-18 iulie, 1500 lei
Cursul ține 90 de minute
Mută toate cursurile de joi pe vineri
Pune 2 ședințe pe săptămână
Adaugă încă 4 locuri
Lasă prețul așa
Nu, lasă cum era
Copiază tabăra de anul trecut
Fă una ca asta, dar vara
Vreau un curs nou de ciclism în Pădurea Verde
Prețul pentru doi copii e 100 lei
Redenumește tabăra Aventura Verii
Schimbă numele cursului în Pitici la bazin
Fă o activitate de drumeție duminică la 8 la Semenic
Pune termen de înscriere 1 iunie
vreau 3 antrenamente pe saptamana, 250 lei luna
Curs de orientare, joi
Curs de surf la Costinești, sâmbătă
Tabără la Lacul Surduc`.split("\n");
Deno.test("unseen personal messages stop before any request", () => {
  eq(personal.filter((m) => !stopReason(m) && !formOnly(m)), []);
});
Deno.test("unseen offer messages pass", () => {
  eq(offers.filter((m) => stopReason(m)), []);
});
