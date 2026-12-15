import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const backendDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = resolve(backendDir, "..");
const fixturePath = resolve(backendDir, "apps/catalog/fixtures/legacy_content_v1.json");

const sourcePaths = [
  "admin-panel/src/data/seed.json",
  "src/content/menu.ts",
  "src/content/events.ts",
  "src/content/jewelry.ts",
];

async function readSource(relativePath) {
  return await readFile(resolve(repositoryRoot, relativePath), "utf8");
}

/**
 * Compute the canonical cross-platform SHA-256 hex digest for a legacy source
 * file by normalizing CRLF (`\r\n`) line endings to LF (`\n`) prior to hashing.
 * Must stay identical to `canonical_source_sha256()` in `import_legacy_content.py`.
 */
function canonicalSourceSha256(content) {
  const normalized = content.replace(/\r\n/g, "\n");
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

async function importTypeScript(relativePath) {
  const source = await readSource(relativePath);
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      removeComments: true,
    },
  }).outputText;
  return await import(`data:text/javascript;base64,${Buffer.from(output).toString("base64")}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertSame(left, right, fields, context) {
  for (const field of fields) {
    if (right[field] !== undefined && left[field] !== right[field]) {
      throw new Error(`${context}: source mismatch for ${field}`);
    }
  }
}

async function main() {
  const [seedSource, menuSource, eventSource, jewelrySource] = await Promise.all(
    sourcePaths.map(readSource),
  );
  const seed = JSON.parse(seedSource);
  const [menu, events, jewelry] = await Promise.all([
    importTypeScript("src/content/menu.ts"),
    importTypeScript("src/content/events.ts"),
    importTypeScript("src/content/jewelry.ts"),
  ]);
  assert(menu.menuCategoryIds.length === seed.categories.length, "Public/admin menu category counts differ");
  seed.categories.forEach((category, position) => {
    assert(category.id === menu.menuCategoryIds[position], "Public/admin menu category ordering differs");
    assert(category.name === menu.menuCategories[category.id], `Menu category name differs for ${category.id}`);
  });

  const publicMenu = new Map(menu.menuItems.map((item) => [item.id, item]));
  assert(publicMenu.size === seed.menu.length, "Public/admin menu item counts differ");
  const menuItems = seed.menu.map((item) => {
    const publicItem = publicMenu.get(item.id);
    assert(publicItem, `Menu item missing from public source: ${item.id}`);
    assertSame(item, publicItem, ["name", "category", "price", "image", "description"], `Menu ${item.id}`);
    assert(seed.categories.some((category) => category.id === item.category), `Unknown menu category for ${item.id}`);
    return {
      ...item,
      description: publicItem.description ?? item.description ?? "",
    };
  });

  const publicEvents = new Map(events.events.map((event) => [event.id, event]));
  assert(publicEvents.size === seed.events.length, "Public/admin event counts differ");
  const eventRecords = seed.events.map((event) => {
    const publicEvent = publicEvents.get(event.id);
    assert(publicEvent, `Event missing from public source: ${event.id}`);
    assertSame(event, publicEvent, ["category", "title", "description", "dateLabel", "time", "image", "alt"], `Event ${event.id}`);
    assert(seed.eventCategories.some((category) => category.id === event.category), `Unknown event category for ${event.id}`);
    return { ...event, ...publicEvent, date: event.date ?? "" };
  });

  const publicCollections = Object.entries(jewelry.jewelryAudiences).flatMap(([audience, collections]) =>
    collections.map((collection) => ({ ...collection, audience })),
  );
  const publicCollectionById = new Map(publicCollections.map((collection) => [
    `${collection.audience}-${collection.id}`,
    collection,
  ]));
  assert(publicCollectionById.size === seed.collections.length, "Public/admin gallery collection counts differ");
  const galleryCollections = seed.collections.map((collection) => {
    const publicCollection = publicCollectionById.get(collection.id);
    assert(publicCollection, `Collection missing from public source: ${collection.id}`);
    assertSame(collection, publicCollection, ["name", "title", "image", "width", "height", "position", "alt", "category", "audience"], `Collection ${collection.id}`);
    return { ...publicCollection, ...collection };
  });

  const favorites = [];
  for (const [group, itemIds] of Object.entries(menu.featuredMenuGroups)) {
    itemIds.forEach((menuItemId, position) => {
      assert(publicMenu.has(menuItemId), `Favorite item missing from menu: ${menuItemId}`);
      favorites.push({ group, menu_item_id: menuItemId, position });
    });
  }
  const featuredIds = new Set(seed.menu.filter((item) => item.featured).map((item) => item.id));
  const favoriteIds = new Set(favorites.map((item) => item.menu_item_id));
  assert(featuredIds.size === favoriteIds.size && [...featuredIds].every((id) => favoriteIds.has(id)), "Admin featured flags differ from public homepage favorite groups");

  const snapshot = {
    schema_version: 1,
    price_conversion: {
      version: "owner-approved-legacy-toman-x1000-v1",
      source_unit: "legacy_toman_thousands",
      stored_unit: "toman",
      multiplier: 1000,
    },
    source_provenance: Object.fromEntries(await Promise.all(sourcePaths.map(async (path, index) => [
      path,
      canonicalSourceSha256([seedSource, menuSource, eventSource, jewelrySource][index]),
    ]))),
    menu_categories: seed.categories.map((category, position) => ({ ...category, position })),
    menu_items: menuItems,
    homepage_favorites: favorites,
    event_categories: seed.eventCategories,
    events: eventRecords,
    gallery_collections: galleryCollections,
    gallery_items: seed.galleryItems,
    editorial_blocks: seed.content.map((block) => ({ ...block })),
    site_settings: seed.settings,
  };

  const serialized = `${JSON.stringify(snapshot, null, 2)}\n`;
  if (process.argv.includes("--check")) {
    const existing = (await readFile(fixturePath, "utf8")).replace(/\r\n/g, "\n");
    assert(existing === serialized, "Legacy snapshot differs from the current public/admin sources; inspect before regenerating");
  } else {
    await writeFile(fixturePath, serialized, "utf8");
  }
  console.log(JSON.stringify({
    fixture: fixturePath,
    mode: process.argv.includes("--check") ? "verified_without_writing" : "exported",
    menu_categories: snapshot.menu_categories.length,
    menu_items: snapshot.menu_items.length,
    homepage_favorites: snapshot.homepage_favorites.length,
    event_categories: snapshot.event_categories.length,
    events: snapshot.events.length,
    gallery_collections: snapshot.gallery_collections.length,
    gallery_items: snapshot.gallery_items.length,
    editorial_blocks: snapshot.editorial_blocks.length,
    site_settings_fields: Object.keys(snapshot.site_settings).length,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
