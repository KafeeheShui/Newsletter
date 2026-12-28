// Laag 1 — verzamelen. RSS (alleen NL) + Google Search-grounding per markt in de
// scope van het profiel (lokale taal), plus trendwatch (UK/DK) als het profiel
// dat vraagt. Grounding-redirects worden opgelost; social/dubbel wordt geweerd.

import Parser from "rss-parser";
import { SOURCES, MARKET_QUERIES, BARCELONA_QUERY, TRENDWATCH_QUERY } from "../config.mjs";
import { geminiCall, parseJsonArray } from "./gemini.mjs";
import { resolveFinalUrl, mapLimit } from "./util.mjs";

const rss = new Parser({ timeout: 10000 });

// Backlog-modus (env BACKLOG_SINCE gezet): meer zoekpassen, want er is een hele
// achterstand sinds het voorjaar op te halen. Steady state: 2 passen volstaan.
const PASSES = process.env.BACKLOG_SINCE ? 3 : 2;

const GROUND_INSTRUCTIONS = `Geef UITSLUITEND een JSON-array van gevonden berichten, elk:
{"title":"...","url":"https://... (de echte bron-URL)","source":"naam van de bron","snippet":"korte feitelijke samenvatting","date":"YYYY-MM-DD of null","country":"NL|BE|FR|DE|ES|PT|UK|DK"}.
Regels: alleen echte nieuwsberichten met een bron-URL EN een concrete gedateerde aanleiding — een opening, besluit, vergunning, tender/aanbesteding, start, uitbreiding, pilot of aankondiging. Ontwikkelingen vanaf het voorjaar van 2026 tellen mee, ook als ze niet van deze week zijn. WEER: tijdloze beschrijvingen van al langer bestaande locaties/faciliteiten zonder recente ontwikkeling, marktrapporten, 'industry report/market trends', algemene how-to/blog/listicle, productpagina's of webshops, en Wikipedia. Alleen items die relevant zijn voor een verplaatsbaar outdoor drop-in saunaconcept aan water/natuur/horeca/recreatie. Geen tekst buiten de JSON.`;

export async function collect({ fundingSince, markets, trendwatch, filterModel, ledger, focus = "" }) {
  const candidates = [];

  // RSS-feeds zijn NL — alleen ophalen als Nederland in de profiel-scope zit.
  if (markets.includes("Nederland")) {
    for (const feedUrl of SOURCES.rss) {
      try {
        const feed = await rss.parseURL(feedUrl);
        for (const item of (feed.items || []).slice(0, 20)) {
          candidates.push({
            title: item.title?.trim() || "",
            url: item.link?.trim() || "",
            source: feed.title || feedUrl,
            snippet: (item.contentSnippet || item.content || "").replace(/<[^>]+>/g, " ").slice(0, 400),
            date: item.isoDate || item.pubDate || null,
          });
        }
      } catch {
        /* feed kapot: overslaan */
      }
    }
  }

  // Grounded search per markt in de scope, in de lokale taal.
  for (const market of markets) {
    const q = MARKET_QUERIES[market];
    if (!q) continue;
    // Meerdere passen: Google Search grounding is niet-deterministisch, meer runs
    // leveren meer en stabielere kandidaten (dubbelen worden later ontdubbeld).
    for (let pass = 1; pass <= (market === "Nederland" ? Math.max(5, PASSES) : market === "België" ? Math.max(3,PASSES) : PASSES); pass++) {
      const { text } = await geminiCall({
        model: filterModel,
        prompt: `${market === "Spanje" && pass === 1 ? BARCELONA_QUERY : q} ${market === "Nederland" ? [
          "Concurrenten. Check Kuuma én kleinere lokale aanbieders van strand-, boot-, pop-up- en buurtsauna’s. Zoek openingen, aanvragen, sluitingen, extra units, tarieven, rittenkaarten, sessieduur, capaciteit en winterroosters bij exploitanten en regionale pers.",
          "Wellness en sport. Zoek concrete Nederlandse pilots, deelnamecijfers en verdienmodellen rond contrasttherapie, koudwaterclubs, social sauna, infrarood bij padel en sportscholen. Zoek partners, prijzen en resultaten.",
          "Locaties en beleid. Zoek bij gemeenten, officiële bekendmakingen, TenderNed en recreatieschappen naar aanvragen, afwijzingen, concessies, winterexploitatie en partnerkansen aan water. Zoek deadlines en voorwaarden.",
          "Amsterdam en landelijk: volg The Sauna Club, Badhus, Badhuis, Holy, Stoom, Soki, Warm Hearts, Billie’s en nieuwe namen. Zoek crowdfunding, verbouwing, vacatures voor nieuwe vestigingen, schepen en kerken. Ook stedelijk en indoor toelaten.",
          "Ontdek onbekende aanbieders door heel Nederland, ook buiten de Randstad. Zoek lokale pers, boekingsplatforms, gemeentebladen, recreatieparken, surfclubs, havens en crowdfunding naar nieuwe deelbare sessies, pop-ups, vergunningen en uitbreidingen. Regiofocus deze ronde: "+["Groningen Friesland Drenthe Overijssel","Gelderland Utrecht Flevoland","Zeeland Limburg Noord-Brabant","Noord-Holland Zuid-Holland Wadden"][Math.floor(Date.now()/1209600000)%4]
        ][(pass-1)%5] : market==="België" ? ["Vlaanderen en kust: gedeelde buitensauna, saunavlot, haven, winterzwemmen, nieuwe aanbieders en tarieven.","Wallonie et Bruxelles : ouvertures, sauna collectif flottant, séances publiques, permis, financement participatif, baignade et concessions. Sources francophones.","Brussel, Oostkantons en heel België: zoek concessies, omgevingsvergunningen, partners en pilots. Auch Gemeinschaftssauna, See und Genehmigungen."][(pass-1)%3] : ""}\n\n${GROUND_INSTRUCTIONS}\nEditiefocus (leidend boven algemene selectiecriteria): ${focus}`,
        grounding: true,
        ledger,
        label: `collect:${market}#${pass}`,
      });
      for (const it of parseJsonArray(text)) if (it && it.url) candidates.push({ ...it, market });
    }
  }

  if (fundingSince) {
    for (const market of markets) {
      const sources = market === "Nederland"
        ? "CrowdAboutNow, Collin Crowdfund, Geldvoorelkaar, Horeca Crowdfunding Nederland, Voordekunst"
        : "Spreds, WinWinner, Bolero Crowdfunding, LITA, Growfunding, Ulule. Zoek ook Franstalig: financement participatif sauna collectif, bain nordique, péniche";
      for (const angle of [sources, "Lokale pers, eigen voorverkoop, investeerderspagina's, coöperaties en campagne-updates, ook onbekende initiatiefnemers"]) {
        const {text} = await geminiCall({
          model: filterModel, grounding:true, ledger, label:"funding:"+market,
          prompt: GROUND_INSTRUCTIONS+"\nMaandonderzoek. Voor deze zoekopdracht geldt vanaf "+fundingSince+" tot vandaag, uitsluitend projecten in "+market+". Zoek ook originele crowdfundingpagina’s en gedateerde updates over social sauna, badhuis, bootsauna, strand, kerk, sportherstel en cold plunge, ook binnen. Zoek lancering, financieringsdoel, werkelijk opgehaald bedrag, deadline, verlenging, mislukking en opening. Vermeld datum, plaats, initiatiefnemer en status in snippet. Geen aannames. Zoek via "+angle
        });
        for(const it of parseJsonArray(text)) if(it?.url)candidates.push({...it,market});
      }
    }
  }

  // Trendwatch (UK/DK) alleen als het profiel dat vraagt.
  if (trendwatch) {
    const { text } = await geminiCall({
      model: filterModel,
      prompt: `${TRENDWATCH_QUERY}\n\n${GROUND_INSTRUCTIONS}\nEditiefocus: ${focus}`,
      grounding: true,
      ledger,
      label: "collect:trendwatch",
    });
    for (const it of parseJsonArray(text)) if (it && it.url) candidates.push({ ...it, market: "trendwatch" });
  }

  // Redirects oplossen naar echte bron-URL, social/dubbel weren.
  const resolved = await mapLimit(candidates, 6, async (c) => ({ ...c, url: await resolveFinalUrl(c.url) }));
  const SOCIAL = ["facebook.com", "instagram.com", "twitter.com", "x.com"];
  const seen = new Set();
  return resolved.filter((c) => {
    if (!c.url || seen.has(c.url) || SOCIAL.some((h) => c.url.includes(h))) return false;
    // Onopgeloste grounding-redirect: geen nette, citeerbare bron-URL → weren
    // i.p.v. een rauwe vertexaisearch-link in de mail tonen.
    if (c.url.includes("grounding-api-redirect")) return false;
    seen.add(c.url);
    return true;
  });
}
