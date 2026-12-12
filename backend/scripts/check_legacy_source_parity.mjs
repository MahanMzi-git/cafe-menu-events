/** Compare the import snapshot with preserved pre-React source content. */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import { JSDOM } from "jsdom";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFile(resolve(root, path), "utf8");
const doc = async (path) => new JSDOM(await read(path)).window.document;
const data = JSON.parse(await read("backend/apps/catalog/fixtures/legacy_content_v1.json"));
const mismatches = [];

const menu = await doc("cafe-menu-events-main/menu.html");
const menuRows = [...menu.querySelectorAll("[data-menu-item]")];
for (const row of menuRows) {
  const item = data.menu_items.find((item) => item.name === row.dataset.name);
  if (!item || !row.textContent.includes(item.price) || item.category !== row.dataset.category) {
    mismatches.push(`Menu content: ${row.dataset.name}`);
  }
}
if (menuRows.length !== data.menu_items.length) mismatches.push("Menu count differs");

const home = await doc("cafe-menu-events-main/index.html");
const favoriteRows = [...home.querySelectorAll(".popular-row")];
let descriptions = 0;
for (const row of favoriteRows) {
  const name = row.querySelector("dt")?.childNodes[0]?.textContent.trim();
  const item = data.menu_items.find((item) => item.name === name);
  const description = row.querySelector("small")?.textContent;
  if (description) descriptions++;
  if (!item || (description && item.description !== description) || !data.homepage_favorites.some((favorite) => favorite.menu_item_id === item.id)) {
    mismatches.push(`Homepage favorite: ${name}`);
  }
}
if (favoriteRows.length !== data.homepage_favorites.length) mismatches.push("Favorite count differs");

const events = await doc("cafe-menu-events-main/events.html");
const eventRows = [...events.querySelectorAll("article.program")];
for (const row of eventRows) {
  const title = row.querySelector(".program-info h2")?.textContent;
  const event = data.events.find((event) => event.title === title);
  if (!event || event.dateLabel !== row.querySelector(".program-date")?.textContent || event.time !== row.querySelector("time")?.textContent) {
    mismatches.push(`Legacy event: ${title}`);
  }
}
if (eventRows.length !== data.events.length) mismatches.push("Event count differs");

// The retained file only defines frozen collection records on window. It runs
// in a fresh VM without filesystem, network, process or module access.
const context = { window: {} };
vm.runInNewContext(await read("cafe-menu-events-main/shop-data.js"), context, { timeout: 1000 });
let collections = 0;
for (const [audience, records] of Object.entries(context.window.sinadiaJewelryAudiences)) {
  for (const row of records) {
    collections++;
    const id = `${audience}-${row.id}`;
    const collection = data.gallery_collections.find((collection) => collection.id === id);
    for (const field of ["name", "title", "width", "height", "position", "alt"]) {
      if (!collection || collection[field] !== row[field]) mismatches.push(`Collection ${id}: ${field}`);
    }
  }
}
if (collections !== data.gallery_collections.length) mismatches.push("Collection count differs");

console.log(JSON.stringify({
  status: mismatches.length ? "FAIL" : "PASS",
  legacy_menu_rows: menuRows.length,
  legacy_homepage_favorite_rows: favoriteRows.length,
  legacy_ingredient_descriptions: descriptions,
  legacy_event_rows: eventRows.length,
  legacy_gallery_collections: collections,
  mismatches,
  method: "Static source parity; this is not Playwright/browser evidence",
}, null, 2));
if (mismatches.length) process.exitCode = 1;
