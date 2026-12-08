# SAMI – Répartition automatique des gardes

Site web de la maison médicale de garde SAMI :

- chaque médecin a son compte, saisit ses **indisponibilités** sur un calendrier et choisit ses **options d'enchaînement** (2, 3 ou 4 créneaux de suite) ;
- la coordination (administrateur) crée les **périodes**, lance la **répartition automatique**, ajuste à la main si besoin, puis **publie** le planning ;
- chacun consulte le planning, l'imprime, l'exporte vers Excel ou ajoute ses gardes à son agenda (.ics).

## Créneaux de garde (4 h)

| Jour | Créneaux |
|---|---|
| Lundi → vendredi | 20h–minuit |
| Samedi | 16h–20h, 20h–minuit |
| Dimanche et jours fériés | 8h–12h, 12h–16h, 16h–20h, 20h–minuit |

Les jours fériés nationaux sont calculés automatiquement (Pâques, Ascension, Pentecôte compris). On peut en ajouter d'autres par période.

## Règles de la répartition automatique

1. Jamais de garde sur une indisponibilité (journée entière ou créneau précis).
2. **6 gardes par médecin** et par période (modifiable pour la période, ou par médecin).
3. Équité du nombre de gardes entre médecins.
4. Équité des gardes de samedi, dimanche et jours fériés.
5. Option « 2 / 3 / 4 créneaux de suite » : le médecin qui l'a cochée se voit proposer **une fois** par période un enchaînement sur un jour à plusieurs créneaux. Ce n'est pas systématique. Sans option, un médecin n'a jamais deux créneaux le même jour.
6. **Écart obligatoire de 4 jours** entre deux jours de garde d'un même médecin (garde le lundi → prochaine au plus tôt le vendredi). Cela exclut aussi « samedi soir + dimanche matin ».
6 bis. **Au plus 2 jours de garde par mois** et par médecin, et si possible au moins 1. Un enchaînement de plusieurs créneaux le même jour compte pour un seul jour.
7. Créneaux **souhaités** : attribués en priorité au médecin qui les a demandés, dans la limite de son quota et de l'équité.
8. **Limite d'indisponibilités** : chaque médecin peut marquer au maximum la moitié des créneaux de la période comme indisponibles (par exemple 74 sur 148). Le site bloque au-delà et signale les dépassements à la coordination.
9. **Gardes supplémentaires** : un médecin peut indiquer qu'il souhaite jusqu'à 7 à 12 gardes (onglet « Mes options »). Il reçoit d'abord ses 6 gardes comme tout le monde. Les créneaux restés libres une fois tous les médecins servis sont ensuite répartis entre les volontaires, dans la limite de leur maximum et de leurs disponibilités.

L'algorithme fait 400 essais et garde le meilleur. Le résultat reste modifiable à la main.

---

## Essayer tout de suite (mode démonstration)

Ouvrez `index.html` dans votre navigateur (double-clic). Sans configuration, le site démarre en **mode démonstration** avec 25 médecins fictifs. Les données restent dans votre navigateur. Choisissez « Claire Coordinatrice » pour voir le côté administrateur.

---

## Mise en ligne (gratuite)

Il faut deux services gratuits :
- **Supabase** : comptes utilisateurs et base de données ;
- **GitHub Pages** (ou Netlify) : héberge les pages du site.

### Étape 1 – Créer la base de données (Supabase)

1. Créez un compte sur <https://supabase.com>, puis **New project**. Choisissez la région **Europe (Paris ou Frankfurt)**.
2. Menu **SQL Editor** → **New query** : collez tout le contenu de [`supabase/schema.sql`](supabase/schema.sql) → **Run**.
3. Menu **Authentication → Sign In / Providers → Email** : laissez « Confirm email » activé (recommandé).

### Étape 2 – Relier le site à la base

1. Dans Supabase : **Project Settings → API** (ou **Data API / API Keys**). Copiez :
   - la **Project URL** (`https://xxxx.supabase.co`) ;
   - la clé publique **anon** / **publishable**. Ne prenez **jamais** la clé `service_role` / `secret`.
2. Collez-les dans [`js/config.js`](js/config.js) :
   ```js
   window.SAMI_CONFIG = {
     SUPABASE_URL: 'https://xxxx.supabase.co',
     SUPABASE_ANON_KEY: 'eyJ...'
   };
   ```
   La clé publique peut apparaître dans le site sans risque : les données sont protégées par les règles de sécurité du fichier `schema.sql`.

### Étape 3 – Publier le site (GitHub Pages)

1. Créez un compte sur <https://github.com>, puis **New repository** (par exemple `sami-gardes`).
2. **Add file → Upload files** : déposez tout le contenu du dossier (`index.html`, `css/`, `js/`, `supabase/`, `README.md`) → **Commit changes**.
3. **Settings → Pages** → Source : **Deploy from a branch**, branche `main`, dossier `/ (root)` → **Save**.
4. Après une minute, le site est en ligne à l'adresse `https://VOTRE-NOM.github.io/sami-gardes/`.
5. Dans Supabase, **Authentication → URL Configuration** : mettez cette adresse dans **Site URL**. Les liens de confirmation par e-mail mèneront ainsi au site.

> Un dépôt GitHub public rend le code visible par tous. Ce n'est pas un problème : le code ne contient aucune donnée, et la base est protégée. Pour un dépôt privé, utilisez plutôt Netlify (glisser-déposer du dossier sur <https://app.netlify.com/drop>).

### Étape 4 – Devenir administrateur

1. Ouvrez le site et cliquez sur **Créer un compte médecin** avec votre propre adresse. Confirmez l'e-mail.
2. Dans Supabase → **SQL Editor**, exécutez (avec votre adresse) :
   ```sql
   update public.profiles set role = 'admin', actif = true
   where email = 'votre.adresse@exemple.fr';
   ```
3. Reconnectez-vous : les onglets **Répartition**, **Périodes** et **Médecins** apparaissent. Si vous ne prenez pas de gardes, décochez « Gardes » sur votre ligne.

## Utilisation au quotidien

1. **Médecins** : chaque médecin crée son compte ; vous le validez en cochant « Actif ».
2. **Périodes** : créez une période, par exemple un trimestre. Elle s'ouvre en « Saisie des indisponibilités ».
3. Les médecins saisissent leurs indisponibilités et leurs options.
4. Passez la période en **Saisie fermée**.
5. **Répartition** → **Générer automatiquement**. Vérifiez le tableau « Équilibre par médecin », ajustez si besoin, puis **Enregistrer**.
6. **Publier le planning** : il devient visible par tous les médecins.

> Avec 6 gardes par médecin, il faut assez de médecins pour couvrir tous les créneaux. Un trimestre compte environ 150 créneaux, soit environ 25 médecins. Le site affiche la capacité et signale les créneaux non couverts.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | page du site |
| `css/style.css` | mise en forme |
| `js/config.js` | **à remplir** : adresse et clé Supabase |
| `js/calendar.js` | jours fériés, créneaux |
| `js/scheduler.js` | algorithme de répartition |
| `js/data.js` | accès aux données (Supabase ou démo) |
| `js/app.js` | écrans du site |
| `supabase/schema.sql` | tables et règles de sécurité |

## Données de santé / RGPD

Le site ne stocke que des noms, des e-mails et des disponibilités, pas de données patients. Choisissez une région européenne dans Supabase. Informez les médecins de l'usage de leurs données.
