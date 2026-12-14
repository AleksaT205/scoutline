# Oglasi koji više ne važe

Novi leadovi se sami sklanjaju iz liste kad oglas više ne važi. Lead dobija status `hidden` i događaj sa razlogom (vidi se u detalju leada); može da se vrati ručno. Leadovi koje je tim sačuvao ili već obrađuje (contacted, replied…) se ne diraju.

## Pravila (`packages/shared/src/lead-expiry.ts`, testirano)
| Slučaj | Kada se sklanja |
|---|---|
| Ima rok | dan posle roka |
| Freelancer.com, Codeur, Upwork i slične table, bez roka | 14 dana od objave |
| Ostali projekti bez roka | 30 dana |
| Oglasi za posao | 30 dana |
| Signali (intent) | 45 dana |
| Tender bez roka | 60 dana |

Ako nema datuma objave, računa se od dana kad ga je Scoutline video.

## Kako radi (`apps/worker/src/pipeline/expire.ts`)
- **Jednom dnevno** (i pri startu workera): prolazi nove leadove i sklanja istekle po pravilima iznad.
- **U svakom krugu** (na minut): proverava 12 linkova da li oglas još postoji, najpre neproverene i najbolje ocenjene; isti link ponovo posle 3 dana. Odgovor 404 ili 410 → lead se sklanja. Blokade i greške mreže ne znače ništa. Linkovi iz mejlova se ne proveravaju (traže prijavu).

Lokalno (prvo pokretanje): sklonjeno 1.985 od 23.620 novih leadova — najviše Freelancer.com stariji od 14 dana (1.128) i TED tenderi sa prošlim rokom (631).
