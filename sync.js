const fs = require("fs");

const sources = JSON.parse(fs.readFileSync("sources.json", "utf8"));
const DEFAULT_GROUP = "قنوات السيرفر";
const ROWS_PER_INSERT = 10;

function sqlEscape(s) {
  if (s == null) return "";
  return String(s).replace(/'/g, "''").replace(/\0/g, "").replace(/\r/g, "").substring(0, 4000);
}

function parseM3u(text, group) {
  const out = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  let name = null, logo = "", ua = "", ref = "";
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#EXTINF:")) {
      const lm = line.match(/tvg-logo="([^"]*)"/i);
      logo = lm ? lm[1].trim() : "";
      const um = line.match(/http-user-agent="([^"]*)"/i);
      if (um) ua = um[1].trim();
      const rm = line.match(/http-referrer="([^"]*)"/i);
      if (rm) ref = rm[1].trim();
      const ci = line.lastIndexOf(",");
      name = ci !== -1 ? line.substring(ci + 1).trim() : "قناة";
    } else if (!line.startsWith("#") && /^(https?|rtmp|rtsp|rtp|udp):\/\//i.test(line)) {
      out.push({ name: name || "قناة", url: line, group, logo, ua, referer: ref });
      name = null; logo = ""; ua = ""; ref = "";
    }
  }
  return out;
}

(async () => {
  const all = [];
  const seen = new Set();

  for (const src of sources) {
    console.log(`📥 ${src.url}`);
    try {
      const r = await fetch(src.url, { headers: { "User-Agent": "Mozilla/5.0 SAIDTV" } });
      const text = await r.text();
      const ch = parseM3u(text, src.group || DEFAULT_GROUP);
      console.log(`   → ${ch.length} channels`);
      for (const c of ch) {
        if (!seen.has(c.url)) { seen.add(c.url); all.push(c); }
      }
    } catch (e) {
      console.log(`   ❌ ${e.message}`);
    }
  }

  console.log(`✅ Total unique: ${all.length}`);

  const ws = fs.createWriteStream("channels.sql");
  ws.write("DELETE FROM channels;\n");
  for (let i = 0; i < all.length; i += ROWS_PER_INSERT) {
    const batch = all.slice(i, i + ROWS_PER_INSERT);
    const rows = batch.map(c => `('${sqlEscape(c.name)}','${sqlEscape(c.url)}','${sqlEscape(c.group)}','${sqlEscape(c.logo)}','${sqlEscape(c.ua)}','${sqlEscape(c.referer)}','live')`).join(",\n");
    ws.write(`INSERT OR IGNORE INTO channels (name,url,grp,logo,ua,referer,type) VALUES\n${rows};\n`);
  }
  ws.end();
  await new Promise(r => ws.on("finish", r));
  console.log("✅ channels.sql ready");
})();