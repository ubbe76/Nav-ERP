---
paths:
  - "apps/web/styles/**"
  - "apps/web/**/*.css"
  - "apps/web/lib/themes.ts"
  - "apps/web/lib/themeCore.ts"
  - "apps/web/lib/hubIcons.tsx"
  - "apps/web/lib/moduleNav.ts"
  - "apps/web/app/system/teman/**"
  - "packages/shared/src/theme-core.ts"
  - "packages/shared/src/themes.ts"
  - "apps/api/test/theme*"
  - "apps/api/test/hub-icons*"
---

# Färgteman och tokens (arkitekturprincip 8)

- Varje färg (inklusive skuggor och överlägg) är en temaberoende token i `apps/web/styles/tokens.css` som definieras i **varje** `:root[data-theme="<id>"]`-block — aldrig i det delade `:root`-blocket, där bara temaoberoende saker bor (radier, spacing, `--neutral-*`-primitiverna).
- Komponenter använder **bara semantiska tokens**: inga hex/rgb/hsl-värden, inga `--neutral-*`, inga `var(--x, fallback)` som döljer en saknad token.
- Bakgrundstokens har ett textpar (`--status-*-bg`/`-text`, `--accent`/`--accent-text`) — text på en tonad yta tar paret eller temats egna texttokens.
- **Roller:** `--accent` är fyllnad/linje (knappar, aktiv meny, flikar, fokusringar) och `--accent-fg` accenten som **textfärg** (länkar, rubriker) — de skiljer sig i mörkt tema och ett snäpp i ljust. De rena `--status-*` är bara prickar/staplar/linjer; statustext använder alltid `--status-*-text`.
- Radikonerna på modulsidorna (`HubSections`) kommer från `apps/web/lib/hubIcons.tsx` (lucide-react, nycklat på adress; `/hjalp` skickar `icons={false}`), och `apps/api/test/hub-icons.test.ts` kräver en ikon för varje ny rad i `moduleNav.ts`.
- **Vilket tema som visas** avgör EN regel, `selectTheme` i `lib/themes.ts` (låst ⇒ förvalet; annars användarens sparade val ⇒ webbläsarens `nav-erp-theme` ⇒ förvalet ⇒ `light`), som både `<head>`-skriptet och `ThemeBootProvider` kör. `userTheme` saknas i `/theme-boot`-svaret utan session. Väljaren på `/login` är `<ThemeToggle browserOnly />`: valet sparas bara i webbläsaren (ingen `PATCH /me/settings`, som skulle ge 401), och efter inloggningen vinner användarens eget sparade val. Segmentkontrollen markerar inget segment förrän providerns första effekt har läst webbläsarens val — annars lyser förvalet till ett ögonblick på inloggningssidan.
- **Temat i flikarna:** varje flik är en egen sida (Programramen), och `choose` ändrar bara sin egen `<html>`. `ThemeBootProvider` lyssnar därför på `storage`-händelsen för `nav-erp-theme` (som `choose` skriver) och tillämpar det nya temat utan att spara det igen — flikarna, andra flikar i webbläsaren och andra fönster följer direkt. Ett låst tema eller ett id sidan inte känner rörs inte. Utan lagring (blockerad) följer flikarna först vid nästa laddning.
- **Fältens kanter och fältet med markören** (användaren 2026-12-03: "svårt att hitta rätt fält … när allt har nästan samma färger"): `--color-border-control` har minst **3:1** mot `--color-surface`/`--color-elevated`/`--color-input-surface` (WCAG 1.4.11, `THEME_CONTROL_CONTRAST_PAIRS`), sidans `--color-bg` är ett snäpp mörkare än korten, och ett fält med fokus får `--color-input-focus` som bakgrund utöver accentringen (Field, SearchPicker, ListControls, Budget, verifikatraderna, SettingsForm, ManualSearch — ett nytt eget fält gör likadant). Ljusa temats `--accent-fg` är därför en mörkare grön (`#2f7553`) än fyllnaden: `#337a58` klarar inte 4,5:1 mot den mörkare bakgrunden. För de inbyggda temana är 3:1 ett krav (`theme-tokens.test.ts`); för egna teman bara ett råd (`themeControlContrastFailures`, redigerarens Kontrast med **Justera**, uppladdningsdialogen) — sparade och exporterade teman från före regeln ska fortsätta gå att installera. `deriveTheme` räknar fram en kant som klarar 3:1 och tonen ur accentfärgen; ett sparat tema utan tonen får `var(--color-input-surface)` (ingen ton, som förut).
- **Ett nytt tema** = ett nytt token-block + en rad i `apps/web/lib/themes.ts` (registret som väljaren och `<head>`-skriptet läser; temat sätts före första ritningen på alla sidor).
- **En ny färg:** lägg till en semantisk token i alla temablock **och** en post i katalogen `THEME_TOKENS` (med `fallback`, så sparade egna teman fortsätter fungera) i `packages/shared/src/theme-core.ts` — importfri, kopieras byte för byte till `apps/web/lib/themeCore.ts` (`theme-core-copy.test.ts`), med de inbyggda temanas värden i `BUILTIN_THEME_VALUES` och text-/ytlistorna och kontrastparen (`THEME_CONTRAST_PAIRS`) som testet, servern och temaredigeraren delar.
- `apps/api/test/theme-tokens.test.ts` vaktar alltihop: samma tokenuppsättning i alla teman, registret i synk med blocken, katalogen och blocken exakt lika, inga råa färger eller odefinierade tokens i `components/`/`app/`, och **WCAG AA (4,5:1)** för varje texttoken mot varje yta och för bakgrund/text-paren i varje tema.
- **Typsnitten ligger i repot** (2026-11-22, användarens önskan): Space Grotesk och Figtree som variabla woff2 i `apps/web/app/fonts` (ur google/fonts, SIL OFL 1.1, licenstexterna bredvid och i README:s tredjepartslista), laddade med `next/font/local` i `app/layout.tsx` (`--font-space-grotesk`/`--font-figtree` som förut). `next/font/google` hämtade dem vid varje bygge och föll då och då ("next/font/google queries have exactly one entry") — gå inte tillbaka. Hemsidan har samma filer i `../hemsida/app/fonts`.
