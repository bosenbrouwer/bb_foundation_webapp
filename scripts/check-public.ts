/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * `pnpm check:public`: elke pagina en route uit de build, opgevraagd zonder sessie.
 *
 * **Wat het bewijst.** Twee ringen, elk apart (besluit D24):
 *
 * 1. **De poort van de proxy.** Zonder cookie wordt elke pagina buiten de lijst van openbare
 *    adressen (`lib/auth/public-paths.ts`) de inlog en elke route onder `/api` een 401, ook een
 *    adres dat niet bestaat, ook met de kop van een prefetch en ook een verzoek dat een server
 *    action wil aanroepen.
 * 2. **De binnenkant, zonder de poort.** Dezelfde adressen nog twee keer: met een waardeloze cookie
 *    die de poort wel doorlaat (de poort kijkt alleen of er een cookie is), en met de poort uit
 *    (`PROXY_GATE=off`, werkt alleen lokaal). Elke pagina en route moet dan zelf weigeren: eindigen
 *    op de inlog, of een 401, 403, 404 of 405 geven. Nooit een 200, nooit een 500.
 *
 * Daarbij: elke cronroute geeft zonder token een kale 404.
 *
 * 3. **De headers.** Elk antwoord van een pagina draagt de Content-Security-Policy met een nonce,
 *    ook een doorverwijzing en ook een openbare pagina; een antwoord met HTML zonder CSP is een
 *    fout, waar het ook vandaan komt. De vaste beveiligingsheaders uit `lib/config/next-base.ts`
 *    staan op het antwoord, en de eigen pagina's van de inlogbibliotheek dragen de vaste CSP. Een
 *    project dat `proxy.ts` heeft overgenomen of `withTemplateDefaults` uit `next.config.ts` haalde,
 *    ziet hier dat de headers weg zijn; een test op de configuratie ziet dat niet.
 *
 * Een route krijgt elke methode die schrijft (POST, PUT, PATCH, DELETE): een route met een bewaakte
 * GET en een open DELETE is niet dicht. Een route die op de extensie van een bestand eindigt
 * (`/api/export/orders.pdf`) komt niet langs de proxy; daar telt alleen de binnenkant.
 *
 * **Zonder database en zonder geheimen.** De server start met een lege databaseverbinding en met
 * geheimen die dit script zelf verzint. Een pagina die zonder sessie toch de database raakt, valt
 * daardoor om en is een bevinding. Er is geen `.env.local` nodig, dus dit draait ook in de CI,
 * direct na de build.
 *
 * **Wat het niet bewijst.** Server actions voorbij de poort: die controleert de huisregel
 * `session-first` in de bron. En wat iemand mét een geldige sessie mag: dat is `can()`, en dat
 * bewijzen de e2e en de `check:<domein>`.
 *
 * Draai eerst `pnpm build`: de ronde gaat tegen de build die er staat.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { SIGN_IN_PATH } from "../lib/auth/paths";
import { isPublicPath, PROXY_GATE_ENV, PUBLIC_PATHS } from "../lib/auth/public-paths";
import { TEMPLATE_HEADERS } from "../lib/config/next-base";
import { fetchWithTimeout } from "../lib/integrations/http";
import { STATIC_FILE_EXTENSIONS, wantsNonce } from "../lib/security/csp";
import { judgeCron, judgeCsp, judgeGate, judgeInside, locationPath, missingHeaders, skipsProxy, targetsFromManifest, type Seen, type Target, type TargetKind } from "./lib/public-sweep";
import { runScript } from "./lib/run";
import { SAFE_SERVER_ENV } from "./lib/safe-server-env";

const TIMEOUT_MS = 20_000;
const START_TIMEOUT_MS = 90_000;
const MAX_HOPS = 6;

let passed = 0;
const failures: string[] = [];

function check(name: string, problem: string | undefined): void {
  if (problem === undefined) {
    passed += 1;
    return;
  }
  failures.push(`${name}: ${problem}`);
  console.log(`  FOUT  ${name}: ${problem}`);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => {
        if (typeof address === "object" && address !== null) resolve(address.port);
        else reject(new Error("geen vrije poort gevonden"));
      });
    });
  });
}

interface Server {
  readonly base: string;
  stop(): Promise<void>;
  output(): string;
}

/** Start `next start` op een vrije poort, zonder database en met verzonnen geheimen. */
async function startServer(extra: Readonly<Record<string, string>>): Promise<Server> {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...SAFE_SERVER_ENV,
    /* Lokaal, en uitdrukkelijk geen deploy: alleen dan luistert de schakelaar van de poort. */
    APP_ENV: "local",
    VERCEL_ENV: "",
    AUTH_DEV_LOGIN: "",
    AUTH_URL: base,
    AUTH_TRUST_HOST: "true",
    /* Verzonnen per run: deze ronde heeft nooit een echte sessie of een echt token nodig. */
    AUTH_SECRET: randomBytes(32).toString("base64"),
    CRON_SECRET: randomBytes(32).toString("base64"),
    /* Leeg en niet weg, zodat Next ze niet alsnog uit .env.local vult: wie zonder sessie de database raakt, valt om. */
    DATABASE_URL: "",
    DATABASE_URL_UNPOOLED: "",
    DATABASE_URL_APP: "",
    ...extra,
  };

  let log = "";
  const child: ChildProcess = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", String(port), "--hostname", "127.0.0.1"], { env, stdio: ["ignore", "pipe", "pipe"], shell: false });
  child.stdout?.on("data", (chunk: Buffer) => (log += chunk.toString("utf8")));
  child.stderr?.on("data", (chunk: Buffer) => (log += chunk.toString("utf8")));
  let exited = false;
  child.once("exit", () => (exited = true));

  const stop = (): Promise<void> =>
    new Promise((resolve) => {
      if (exited) {
        resolve();
        return;
      }
      child.once("exit", () => resolve());
      child.kill();
    });

  const deadline = Date.now() + START_TIMEOUT_MS;
  for (;;) {
    if (exited) throw new Error(`de server stopte bij het starten:\n${log.slice(-2000)}`);
    try {
      /* Een bestand uit public/: komt niet langs de proxy, dus zegt alleen of de server luistert. */
      const response = await fetchWithTimeout(`${base}/robots.txt`, { redirect: "manual" }, 2_000);
      await response.arrayBuffer();
      break;
    } catch {
      if (Date.now() > deadline) {
        await stop();
        throw new Error(`de server luisterde niet binnen ${START_TIMEOUT_MS / 1000} seconden:\n${log.slice(-2000)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  return { base, stop, output: () => log };
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Elke methode die schrijft. Een route die er een niet kent, antwoordt met een 405. */
const WRITE_METHODS: readonly Method[] = ["POST", "PUT", "PATCH", "DELETE"];
const WITH_BODY: ReadonlySet<Method> = new Set<Method>(["POST", "PUT", "PATCH"]);

interface Ask {
  readonly method?: Method;
  readonly headers?: Readonly<Record<string, string>>;
}

async function ask(base: string, path: string, options: Ask = {}): Promise<Seen> {
  const method = options.method ?? "GET";
  const response = await fetchWithTimeout(`${base}${path}`, { method, redirect: "manual", cache: "no-store", headers: { ...options.headers }, ...(WITH_BODY.has(method) ? { body: "[]" } : {}) }, TIMEOUT_MS);
  await response.arrayBuffer();
  return {
    status: response.status,
    location: locationPath(response.headers.get("location"), base),
    csp: response.headers.get("content-security-policy"),
    html: (response.headers.get("content-type") ?? "").toLowerCase().startsWith("text/html"),
  };
}

/** Eén antwoord uit een reeks, met het adres waar het op gevraagd is. */
interface Hop extends Seen {
  readonly path: string;
}

/** Het verzoek en elke doorverwijzing erna, met dezelfde koppen, tot het stilstaat. */
async function follow(base: string, path: string, options: Ask = {}): Promise<Hop[]> {
  const hops: Hop[] = [];
  let next = path;
  for (let hop = 0; hop < MAX_HOPS; hop += 1) {
    const seen = await ask(base, next, hop === 0 ? options : { headers: options.headers ?? {} });
    hops.push({ ...seen, path: next });
    if (seen.status < 300 || seen.status >= 400 || seen.location === null || seen.location === "external") break;
    next = seen.location;
  }
  return hops;
}

/** De matcher van de proxy slaat dit adres over: het eindigt op de extensie van een bestand. */
const outsideProxy = (path: string): boolean => skipsProxy(path, STATIC_FILE_EXTENSIONS);

/**
 * De CSP op elk antwoord uit een reeks. Een pagina die langs de proxy kwam, draagt hem met een
 * nonce; al het andere alleen als het HTML is. Elk adres telt één keer per ronde: het inlogscherm
 * is het eind van bijna elke reeks.
 */
function checkCsp(round: Set<string>, kind: TargetKind, hops: readonly Hop[]): void {
  for (const hop of hops) {
    const expectsNonce = kind === "page" && wantsNonce(hop.path, false) && !outsideProxy(hop.path);
    const key = `${String(expectsNonce)} ${hop.path}`;
    if (round.has(key)) continue;
    round.add(key);
    check(`de CSP op ${hop.path}`, judgeCsp(hop, expectsNonce));
  }
}

/* Een waardeloze cookie onder beide namen: de poort ziet een sessiecookie, de inlogbibliotheek kan er niets mee. */
const FORGED = { cookie: "authjs.session-token=vervalst; __Secure-authjs.session-token=vervalst" };

async function sweepGate(base: string, closed: readonly Target[], canary: string): Promise<void> {
  console.log("\n1. De poort van de proxy, zonder cookie");
  const before = failures.length;
  check(`${canary} (bestaat niet)`, judgeGate({ route: canary, path: canary, kind: "page", open: false }, await ask(base, canary), SIGN_IN_PATH));
  check("/api/bestaat-niet", judgeGate({ route: "/api/bestaat-niet", path: "/api/bestaat-niet", kind: "route", open: false }, await ask(base, "/api/bestaat-niet"), SIGN_IN_PATH));
  const gated = closed.filter((target) => !outsideProxy(target.path));
  for (const target of gated) {
    check(`GET ${target.path}`, judgeGate(target, await ask(base, target.path), SIGN_IN_PATH));
    if (target.kind === "page") {
      check(`GET ${target.path} met de kop van een prefetch`, judgeGate(target, await ask(base, target.path, { headers: { "next-router-prefetch": "1", purpose: "prefetch" } }), SIGN_IN_PATH));
      check(`POST ${target.path} als server action`, judgeGate(target, await ask(base, target.path, { method: "POST", headers: { "next-action": "0".repeat(40), "content-type": "text/plain;charset=UTF-8" } }), SIGN_IN_PATH));
    } else {
      for (const method of WRITE_METHODS) check(`${method} ${target.path}`, judgeGate(target, await ask(base, target.path, { method }), SIGN_IN_PATH));
    }
  }
  if (failures.length === before) console.log(`  ok    ${gated.length} adressen, en twee die niet bestaan: elke pagina wordt de inlog, elke route een 401`);
  for (const target of closed.filter((entry) => outsideProxy(entry.path))) console.log(`  let op  ${target.path} eindigt op de extensie van een bestand en komt niet langs de proxy: alleen de binnenkant telt`);
}

async function sweepInside(base: string, closed: readonly Target[], title: string, headers: Readonly<Record<string, string>>): Promise<void> {
  console.log(`\n${title}`);
  const before = failures.length;
  const open = (path: string): boolean => isPublicPath(path);
  const round = new Set<string>();
  for (const target of closed) {
    const hops = await follow(base, target.path, { headers });
    check(`GET ${target.path}`, judgeInside(hops, open));
    checkCsp(round, target.kind, hops);
    if (target.kind === "route") {
      for (const method of WRITE_METHODS) check(`${method} ${target.path}`, judgeInside(await follow(base, target.path, { method, headers }), open));
    }
  }
  if (failures.length === before) console.log(`  ok    ${closed.length} adressen: elk eindigt op de inlog of weigert zelf, en elk antwoord van een pagina draagt de CSP`);
}

/**
 * De headers op wat zonder sessie bereikbaar is: de CSP op elk openbaar adres, de vaste CSP op de
 * eigen pagina's van de inlogbibliotheek, en de vaste beveiligingsheaders op het inlogscherm.
 */
async function sweepHeaders(base: string, open: readonly Target[], hasAuthRoute: boolean): Promise<void> {
  console.log("\n4. De headers op wat openbaar is");
  const before = failures.length;
  const round = new Set<string>();
  for (const target of open) {
    if (target.path.startsWith("/api/cron/")) continue;
    checkCsp(round, target.kind, await follow(base, target.path));
  }

  if (hasAuthRoute) {
    /* Buiten de proxy, dus zonder nonce: de vaste CSP komt uit de headers van next.config.ts. */
    const authError = await ask(base, "/api/auth/error");
    check("de eigen pagina's van de inlogbibliotheek dragen een CSP", authError.csp === null || authError.csp === undefined ? "geen Content-Security-Policy op /api/auth/error: roept next.config.ts withTemplateDefaults nog aan?" : undefined);
  }

  /* De proxy doet ook zijn andere werk nog: het inlogscherm staat er, met een CSP die een nonce noemt. */
  const signIn = await fetchWithTimeout(`${base}${SIGN_IN_PATH}`, { redirect: "manual" }, TIMEOUT_MS);
  await signIn.arrayBuffer();
  check("het inlogscherm staat, met een nonce in de CSP", signIn.status === 200 && /'nonce-[A-Za-z0-9+/=]+'/.test(signIn.headers.get("content-security-policy") ?? "") ? undefined : `status ${signIn.status}, CSP ${signIn.headers.get("content-security-policy") === null ? "ontbreekt" : "zonder nonce"}`);
  const missing = missingHeaders(
    (name) => signIn.headers.get(name),
    TEMPLATE_HEADERS.map((header) => header.key),
  );
  check("de vaste beveiligingsheaders staan op het antwoord", missing.length === 0 ? undefined : `ontbreekt: ${missing.join(", ")}. Roept next.config.ts withTemplateDefaults nog aan?`);
  if (failures.length === before) console.log(`  ok    de CSP op elk openbaar adres, en ${TEMPLATE_HEADERS.length} vaste headers op het inlogscherm`);
}

async function sweepCrons(base: string, crons: readonly Target[]): Promise<void> {
  console.log("\n3. De cronroutes zonder token");
  if (crons.length === 0) {
    console.log("  (geen cronroutes in de build)");
    return;
  }
  const before = failures.length;
  for (const target of crons) {
    check(`GET ${target.path}`, judgeCron(await ask(base, target.path)));
    check(`GET ${target.path} met een verkeerd token`, judgeCron(await ask(base, target.path, { headers: { authorization: "Bearer niet-het-geheim" } })));
  }
  if (failures.length === before) console.log(`  ok    ${crons.length} ${crons.length === 1 ? "route geeft" : "routes geven"} een 404`);
}

runScript(async () => {
  const manifestPath = join(process.cwd(), ".next", "app-path-routes-manifest.json");
  if (!existsSync(join(process.cwd(), ".next", "BUILD_ID")) || !existsSync(manifestPath)) throw new Error("er staat geen build: draai eerst pnpm build.");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, string>;
  const targets = targetsFromManifest(manifest, (path) => isPublicPath(path));
  const closed = targets.filter((target) => !target.open);
  const open = targets.filter((target) => target.open);
  const crons = open.filter((target) => target.path.startsWith("/api/cron/"));

  console.log(`De build kent ${targets.length} pagina's en routes: ${closed.length} achter de sessie, ${open.length} openbaar.`);
  console.log(`De lijst van openbare adressen: ${PUBLIC_PATHS.join(", ")}`);
  for (const target of open) console.log(`  openbaar  ${target.path}`);
  /* Een controle die op een lege lijst slaagt, is geen controle. */
  if (closed.length === 0) throw new Error("de build kent geen enkel adres achter de sessie; dat kan niet kloppen.");

  const canary = `/bestaat-niet-${randomBytes(4).toString("hex")}`;

  const gated = await startServer({});
  try {
    await sweepGate(gated.base, closed, canary);
    await sweepInside(gated.base, closed, "2. Voorbij de poort, met een waardeloze cookie", FORGED);
    await sweepCrons(gated.base, crons);
    await sweepHeaders(
      gated.base,
      open,
      targets.some((target) => target.route.startsWith("/api/auth/")),
    );
  } finally {
    await gated.stop();
  }
  if (failures.length > 0) console.log(`\nDe server zei:\n${gated.output().slice(-3000)}`);

  const ungated = await startServer({ [PROXY_GATE_ENV]: "off" });
  try {
    /* Het bewijs dat de poort echt uit is: het adres dat niet bestaat is nu een gewone 404 en niet meer de inlog. */
    const canarySeen = await ask(ungated.base, canary);
    if (canarySeen.status !== 404) throw new Error(`de poort ging niet uit (${canary} gaf ${canarySeen.status}): de schakelaar ${PROXY_GATE_ENV} werkt alleen in een lokale omgeving.`);
    await sweepInside(ungated.base, closed, "5. De binnenkant, met de poort van de proxy uit", {});
  } finally {
    await ungated.stop();
  }

  console.log(`\n${passed} goed, ${failures.length} fout.`);
  if (failures.length > 0) {
    console.log("\nEen adres dat zonder sessie iets teruggeeft, staat bewust op de lijst (lib/auth/public-paths.project.ts) of begint met requireSession().");
    if (failures.some((failure) => failure.includes("Content-Security-Policy"))) {
      console.log("Een pagina zonder Content-Security-Policy: de CSP komt uit proxy.ts, met een nonce per verzoek, op het verzoek en op het antwoord (lib/security/csp.ts). Is proxy.ts overgenomen, leg hem dan naast die van het template.");
    }
    process.exitCode = 1;
  }
});
