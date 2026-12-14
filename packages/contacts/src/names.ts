/**
 * Rečnici za procenu da li je „Reč Reč“ pored adrese osoba (preneto iz outsourcing-leads, Names.php).
 * Liste nisu potpune; sprečavaju očigledne greške (npr. „North Macedonia“ kao ime i prezime).
 */
const FIRST_NAMES = `marko nikola stefan milan aleksandar dusan nemanja luka lazar filip jovan petar milos vladimir dragan zoran goran nenad
dejan bojan ivan igor srdjan srdan predrag branislav branko miroslav slobodan ljubisa rade radovan darko dalibor sasa vuk uros ognjen
andrija mihajlo mihailo pavle djordje dorde vojislav vojin veljko vlada vladan zeljko zivko tomislav sinisa slavko stevan strahinja danilo
david dimitrije viktor vasilije relja bogdan boris borislav bozidar ratko rajko radomir radoslav momcilo miodrag milorad milenko milutin
mirko mladen nebojsa novak obrad ranko sava savo tihomir velimir zdravko aleksa matija kosta konstantin teodor todor andrej damjan
dragoljub dragomir dragisa dusko emil gavrilo ilija jakov janko jovica josip kristijan ljubomir marjan mateja mile milivoje miljan nikolaj
oliver rastko radisa sreten stanko stojan svetozar tadija vukasin zivorad zarko antonije arsenije blagoje bosko budimir cedomir dobrivoje
jugoslav miladin milivoj milovan mitar momir ninoslav radenko ratomir simo spasoje stanislav svetislav tomo vidoje vitomir vlastimir zivan
zivojin adam edin emir amar damir haris kenan mirza nermin samir senad tarik admir armin denis elvir jasmin mirsad ana marija milica jelena
jovana ivana katarina sara teodora tamara dragana snezana ljiljana gordana biljana vesna mirjana natasa sanja tanja tijana maja marina nina
nevena olivera aleksandra andjela andela bojana danijela daniela danica dusica jasmina jasna kristina ksenija lidija ljubica magdalena
marijana milena mila mina nada nadja natalija olga sandra sladjana sladana slavica sofija sonja suzana svetlana tatjana valentina vera
violeta zorica zorana isidora irena ivona emilija dunja lena lana una iva petra helena anja andrea branka brankica dragica dijana elena
jelica julija lara lea ljubinka marta masa mia milanka mirela monika radmila ruzica senka stanislava tea vanja vida zaklina zeljka zivana
andrijana anica bosiljka dara darinka desanka divna dobrila dubravka dusanka jadranka jovanka kosana leposava milka mira miroslava nadezda
nikolina rada rajka ruza smiljana stana stojanka tina vladislava vukica zagorka amila amina amra azra dzenana emina lejla selma john james
michael robert william richard thomas mark paul peter daniel andrew steven stephen kevin brian george edward chris christopher matthew
anthony alex alexander martin simon ben benjamin sam samuel tom tim nick jack joe joseph max lucas henry leo charles patrick ryan eric scott
jason justin jeff jeffrey greg gregory frank gary larry dennis jerry aaron nathan zach kyle sean ian neil craig stuart graham colin philip
phil hugh mary sarah emma anna laura julia lisa linda karen susan jessica jennifer emily kate katie maria sophie sophia olivia eva eve nicole
natalie rachel claire helen jane amy megan lauren hannah ashley amanda melissa stephanie rebecca michelle kimberly elizabeth barbara nancy
betty margaret patricia carol christine catherine victoria hans klaus andreas markus matthias jan lars sven erik pierre jean luca marco
giovanni carlos juan jose pablo miguel antonio francesco giuseppe alessandro lorenzo matteo stefano paolo roberto fabio franz wolfgang
jurgen dieter uwe tobias florian sebastian christian johannes felix jonas lukas niklas moritz anne marie claudia sabine ursula birgit heike
katrin julie camille chloe manon chiara giulia francesca martina alessandra silvia lucia carmen isabel ines pilar cristina tomasz piotr
krzysztof andrzej pawel michal marcin jakub mateusz agnieszka katarzyna malgorzata joanna andrei mihai alexandru ion cristian gabriel ionut
florin ioana andreea mihaela dimitris giorgos nikos kostas yannis eleni katerina dmitry sergey alexey andrey mikhail tatiana natalia
ekaterina irina anton arno axel benedikt bernd bernhard björn bjoern burkhard carsten christoph claus cornelius detlef dirk dominik egon
elias erich ernst fabian friedrich georg gerald gerd gerhard gernot gottfried guenter guenther gunter günter günther hannes harald hartmut
heiko heinrich heinz helmut helmuth herbert holger horst hubert ingo jakob joachim jochen johann josef juergen jörg joerg julian jürgen kai
karl karsten konrad kurt leon lothar lutz manfred marcel mario maximilian nico nils norbert olaf oskar otto philipp rainer ralf ralph reinhard
reinhold rene rené roland rolf rudolf rüdiger ruediger sascha siegfried steffen stephan thorsten thilo tilo timo torsten ulf ulrich valentin
volker walter werner wilhelm yannick beat urs reto ruedi kaspar nicolas noah adrian dario gian andrin cedric angelika anke annette antje
astrid beate bettina brigitte carina carola caroline charlotte christa christiane christina corinna cornelia dagmar diana doris dorothea
edith elfriede elisabeth elke ellen erika franziska frauke friederike gabi gabriele gerda gisela gudrun hanna heidi helga hildegard ilse ina
ingeborg ingrid irene iris jana janina johanna judith jutta karin katharina kathrin katja kerstin klara kristin larissa luise manuela
margarete margit marion marlene martha melanie michaela miriam nadine natascha pia regina renate rita rosemarie ruth sabrina saskia silke
simone sofia stefanie susanne svenja swantje theresa ulla ulrike ute vanessa verena viktoria waltraud yvonne corinne nathalie seraina
fabienne denise sibylle`;

/** Reči koje su često velikim slovom pored adrese, a nisu imena ljudi. */
const STOP_TOKENS = `albania austria belgium bosnia bulgaria croatia cyprus czech denmark estonia finland france germany greece hungary ireland
italy kosovo latvia lithuania luxembourg macedonia malta moldova montenegro netherlands north south east west norway poland portugal romania
russia serbia slovakia slovenia spain sweden switzerland turkey ukraine united kingdom states america europe asia africa balkans adria
region global international srbija hrvatska bosna hercegovina crna gora makedonija slovenija evropa balkan beograd belgrade novi sad nis
kragujevac subotica zagreb sarajevo podgorica skopje ljubljana tirana pristina banja luka split rijeka maribor london paris berlin vienna bec
budapest sofia bucharest athens prague warsaw moscow rome madrid amsterdam brussels zurich geneva dubai york new city grad contact contacts
kontakt kontakti email mail phone telefon tel fax mob mobile address adresa office offices kancelarija sediste headquarters head main general
generalni director direktor manager menadzer chief officer executive president predsednik partner partners associate senior junior lead
leader team tim department odeljenje sektor sluzba service services servis support podrska sales prodaja marketing media mediji press human
resources ljudski resursi finance finansije legal pravna customer care client clients klijenti korisnici info information informacije
inquiries upiti careers karijera jobs posao about company kompanija firma group grupa holding corporate business poslovni private privacy
policy politika terms uslovi cookie cookies copyright rights reserved prava zadrzana home pocetna news vesti novosti blog more read send
posalji poruka message subscribe newsletter follow our your the and for with from please dear hello welcome dobrodosli monday tuesday
wednesday thursday friday saturday sunday ponedeljak utorak sreda cetvrtak petak subota nedelja working hours radno vreme open closed street
ulica bulevar boulevard avenue road trg square floor sprat technical tehnicki development razvoj research istrazivanje production
proizvodnja quality kvalitet logistics logistika procurement nabavka investor relations public javne odnosi academy akademija center centar
centre data protection zastita podataka licnosti board odbor uprava management rukovodstvo bank banka insurance osiguranje law advokat
advokati attorney attorneys lawyers gmbh ag kg ohg ug se sarl sàrl gesellschaft unternehmen strasse straße str platz weg allee gasse ring
amtsgericht registergericht handelsregister hrb hra registernummer umsatzsteuer ust steuernummer identifikationsnummer geschäftsführer
geschaeftsfuehrer geschäftsführerin geschaeftsfuehrerin geschäftsführung geschaeftsfuehrung vorstand vorsitzender aufsichtsrat inhaber
inhaberin vertreten vertretungsberechtigt verantwortlich inhalt inhalte haftung datenschutz impressum kontaktformular telefax anfahrt
öffnungszeiten oeffnungszeiten deutschland schweiz österreich oesterreich liechtenstein hamburg münchen muenchen köln koeln frankfurt
stuttgart düsseldorf duesseldorf dortmund essen leipzig bremen dresden hannover nürnberg nuernberg bonn mannheim karlsruhe wien graz linz
salzburg innsbruck zürich zuerich bern basel genf lausanne luzern zug winterthur st sankt abteilung bereich leitung leiter leiterin
mitarbeiter ansprechpartner kundenservice vertrieb verkauf einkauf presse personal karriere stellenangebote produkte produkt lösungen
loesungen leistungen mehr erfahren lesen weiter zurück zurueck startseite willkommen herzlich`;

const words = (s: string) => new Set(s.split(/\s+/).filter(Boolean));
const FIRST = words(FIRST_NAMES);
const STOP = words(STOP_TOKENS);
const SURNAME_SUFFIX = /(?:ic|ov|ev|ski|ska|ova|eva|son|sen|sson|enko|escu|ides|poulos|yan|ian|oglu|ez|stein|berg|mann|wicz|czyk)$/;

export const isFirstName = (token: string) => FIRST.has(token);
export const isStopToken = (token: string) => STOP.has(token);
export const surnameLike = (token: string) => SURNAME_SUFFIX.test(token);
