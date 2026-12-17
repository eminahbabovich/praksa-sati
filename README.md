# Evidencija sati na praksi

Mala web aplikacija za praksu. Studenti se registruju, upišu naziv projekta i link na GitHub repo, i unose koliko su sati radili i na čemu. Mentor se prijavi i vidi sve studente u jednoj tabeli (projekat, repo, ukupno sati, ova sedmica, zadnji unos), može otvoriti detalje za svakog i izvesti PDF za sve ili za jednog studenta.

Nema backenda koji treba održavati: frontend su obični HTML/CSS/JS fajlovi, a prijava i baza su na Supabase (besplatni plan je dovoljan).

## Fajlovi

| Fajl | Šta je |
|---|---|
| `index.html` | stranica (prijava, studentski dio, mentorski dashboard) |
| `app.js` | sva logika |
| `style.css` | izgled i PDF stil |
| `config.js` | Supabase URL i ključ (jedino što mijenjaš) |
| `schema.sql` | tabele i prava pristupa, pokreće se jednom u Supabase |

## Postavljanje (15-ak minuta)

### 1. Supabase projekat

1. Napravi račun na [supabase.com](https://supabase.com) i klikni **New project**. Za regiju uzmi Frankfurt (najbliže).
2. Kad se projekat napravi, otvori **SQL Editor → New query**, zalijepi cijeli `schema.sql` i klikni **Run**.
3. Otvori **Project Settings → API Keys** i kopiraj:
   - **Project URL** (izgleda kao `https://abcd1234.supabase.co`)
   - **Publishable key** (`sb_publishable_...`) ili stari **anon public** ključ, oba rade
4. Upiši ih u `config.js`. Tu možeš promijeniti i `naziv` (piše u zaglavlju i na PDF-u).

Ovaj ključ smije biti javan, on je za browser. Podatke štite pravila iz `schema.sql`: student vidi i mijenja samo svoje unose, mentor vidi sve, a niko ne može sam sebi dati ulogu mentora. Nikad ne stavljaj `service_role` / secret ključ u `config.js`.

### 2. Email potvrda (preporuka: isključi)

Supabase po defaultu traži da svako potvrdi email, a besplatni plan šalje samo par mailova na sat. Za interni alat je najlakše isključiti:

**Authentication → Sign In / Providers → Email → Confirm email** isključi i sačuvaj.

Ako je ostaviš uključenu, svako će dobiti mail s linkom i moći će se prijaviti tek nakon klika.

### 3. Deploy

Bilo koji statički hosting radi. Najbrže:

- **Netlify Drop**: otvori [app.netlify.com/drop](https://app.netlify.com/drop) i prevuci cijeli folder. Dobiješ link odmah.
- **GitHub Pages**: stavi fajlove u repo, pa **Settings → Pages → Deploy from a branch** (main, root).
- **Vercel**: `npx vercel` u folderu, ili import repoa na vercel.com.

Kad imaš link, u Supabase otvori **Authentication → URL Configuration** i upiši ga kao **Site URL** (i u **Redirect URLs**). Bez toga linkovi iz mailova (potvrda, nova lozinka) vode na localhost.

### 4. Registracija i mentor

1. Svako od vas se registruje na stranici (ime i prezime, email, lozinka), pa u "Moj projekat" upiše naziv projekta i link na repo.
2. Mentor se registruje isto kao student.
3. Ti mu daš ulogu mentora: u **SQL Editoru** pokreni (s njegovim emailom):

   ```sql
   update public.profiles set role = 'mentor' where email = 'mentor@primjer.ba';
   ```

4. Mentor se odjavi i prijavi ponovo, i umjesto studentskog dijela vidi dashboard.

Kad se svi registruju, možeš zaključati registraciju da se ne bi prijavio neko sa strane: **Authentication → Sign In / Providers → Allow new users to sign up** isključi.

## Kako se koristi

**Student**
- Datum, sati i opis, pa **Dodaj**. Sati se mogu upisati kao `2,5`, `2.5` ili `2:30`.
- Svaki unos ima **Uredi** i **Obriši** (brisanje traži drugi klik).
- Gore desno piše ukupno, ova sedmica i broj radnih dana.

**Mentor**
- Tabela sa svim studentima, klik na repo otvara GitHub.
- **Detalji** otvara sve unose tog studenta.
- **Izvezi PDF** pravi izvještaj za sve: zbirna tabela, pa svaki student na svojoj stranici sa svim unosima i ukupnim satima. **PDF za ovog studenta** radi isto samo za jednog.
- PDF ide preko dijaloga za štampu: kao printer izabere **Sačuvaj kao PDF / Save as PDF**. Naziv fajla je već postavljen (npr. `Sati-svi-2026-12-17`).

**Zaboravljena lozinka**: na prijavi upiši email i klikni "Zaboravio si lozinku?". Stiže link, a stranica onda traži novu lozinku.

## Lokalno pokretanje

Treba bilo koji statički server (zbog `config.js` i Supabase prijave ne otvaraj direktno kao `file://`):

```bash
python -m http.server 8000
# pa otvori http://localhost:8000
```

## Dobro je znati

- Besplatni Supabase projekat se pauzira nakon 7 dana bez ikakvog korištenja. Ako se desi, u dashboardu klikneš **Restore** i podaci su tu.
- Brisanje korisnika u **Authentication → Users** briše i sve njegove unose.
- Sve izmjene u bazi idu kroz `schema.sql`; ako dodaješ kolonu, dodaj i `grant update (...)` za nju ako je student treba mijenjati.
