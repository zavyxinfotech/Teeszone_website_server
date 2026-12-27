// @ts-nocheck
import { fabrics } from "../../../frontend/src/data/fabrics";
import { collections, segments } from "../../../frontend/src/data/navigation";
import { products } from "../../../frontend/src/data/products";
import { reviews } from "../../../frontend/src/data/reviews";
import client from "../src/utils/prisma";
import { hashPassword } from "../src/services/password.service";
import tshirtColorService from "../src/services/tshirt-color.service";
import tippingService from "../src/services/tipping.service";

const VIRTUAL_SLUGS = ["new-arrival", "best-sellers", "mega-sale"] as const;

async function main() {
  // segments
  const segmentIdBySlug = new Map<string, string>();
  for (const [i, seg] of segments.entries()) {
    const row = await client.segment.upsert({
      where: { slug: seg.slug },
      update: { name: seg.name, isNav: true, sortOrder: i, deletedAt: null },
      create: { slug: seg.slug, name: seg.name, isNav: true, sortOrder: i },
    });
    segmentIdBySlug.set(seg.slug, row.id);
  }
  const shopMore = await client.segment.upsert({
    where: { slug: "shop-more" },
    update: { name: "Shop More", isNav: false, sortOrder: 99, deletedAt: null },
    create: { slug: "shop-more", name: "Shop More", isNav: false, sortOrder: 99 },
  });
  segmentIdBySlug.set("shop-more", shopMore.id);

  // groups
  const groupIdByKey = new Map<string, string>();
  for (const seg of segments) {
    const segmentId = segmentIdBySlug.get(seg.slug)!;
    for (const [gi, group] of seg.groups.entries()) {
      const row = await client.segmentGroup.upsert({
        where: { segmentId_title: { segmentId, title: group.title } },
        update: { sortOrder: gi, deletedAt: null },
        create: { segmentId, title: group.title, sortOrder: gi },
      });
      groupIdByKey.set(`${seg.slug}|${group.title}`, row.id);
    }
  }
  const shopMoreGroup = await client.segmentGroup.upsert({
    where: { segmentId_title: { segmentId: shopMore.id, title: "Shop More" } },
    update: { sortOrder: 0, deletedAt: null },
    create: { segmentId: shopMore.id, title: "Shop More", sortOrder: 0 },
  });
  groupIdByKey.set("shop-more|Shop More", shopMoreGroup.id);

  // collections
  const orderBySlug = new Map<string, number>();
  for (const seg of segments) {
    for (const group of seg.groups) {
      group.collections.forEach((slug: string, i: number) => orderBySlug.set(slug, i));
    }
  }
  collections
    .filter((c: any) => c.segment === "shop-more")
    .forEach((c: any, i: number) => orderBySlug.set(c.slug, i));

  const collectionIdBySlug = new Map<string, string>();
  for (const col of collections) {
    const segmentId = segmentIdBySlug.get(col.segment);
    const groupId = groupIdByKey.get(`${col.segment}|${col.group}`);
    if (!segmentId || !groupId) {
      console.warn(`SKIP collection ${col.slug}: unknown segment/group ${col.segment}/${col.group}`);
      continue;
    }
    const isVirtual = (VIRTUAL_SLUGS as readonly string[]).includes(col.slug);
    const row = await client.collection.upsert({
      where: { slug: col.slug },
      update: {
        name: col.name,
        description: col.description,
        isVirtual,
        segmentId,
        groupId,
        sortOrder: orderBySlug.get(col.slug) ?? 0,
        deletedAt: null,
      },
      create: {
        slug: col.slug,
        name: col.name,
        description: col.description,
        isVirtual,
        segmentId,
        groupId,
        sortOrder: orderBySlug.get(col.slug) ?? 0,
      },
    });
    collectionIdBySlug.set(col.slug, row.id);
  }

  // remove collections not in seed
  const allowedCollectionSlugs = [...collections.map((c) => c.slug), ...VIRTUAL_SLUGS];
  await client.collection.deleteMany({
    where: {
      slug: { notIn: allowedCollectionSlugs },
    },
  });

  // remove segments not in seed
  const allowedSegmentSlugs = [...segments.map((s) => s.slug), "shop-more"];
  await client.segment.deleteMany({
    where: {
      slug: { notIn: allowedSegmentSlugs },
    },
  });

  // products
  for (const [pi, p] of products.entries()) {
    const memberships = {
      isNew: p.collections.includes("new-arrival"),
      bestSeller: p.collections.includes("best-sellers"),
      megaSale: p.collections.includes("mega-sale"),
    };
    const flags = {
      isNew: !!p.isNew || memberships.isNew,
      bestSeller: !!p.bestSeller || memberships.bestSeller,
      megaSale: !!p.megaSale || memberships.megaSale,
    };
    for (const key of ["isNew", "bestSeller", "megaSale"] as const) {
      const flagged = key === "isNew" ? !!p.isNew : key === "bestSeller" ? !!p.bestSeller : !!p.megaSale;
      if (flagged !== memberships[key]) {
        console.warn(`FLAG MISMATCH ${p.slug}: ${key} flag=${flagged} membership=${memberships[key]} — seeding as true`);
      }
    }

    const base = {
      name: p.name,
      description: p.description,
      fit: p.fit,
      fabric: p.fabric,
      gsm: p.gsm,
      mrp: p.mrp,
      price: p.price,
      sizes: p.sizes,
      features: p.features,
      ...flags,
      isActive: true,
      sortOrder: pi,
    };
    const row = await client.product.upsert({
      where: { slug: p.slug },
      update: { ...base, deletedAt: null },
      create: { id: p.id, slug: p.slug, ...base },
    });

    await client.productColor.deleteMany({ where: { productId: row.id } });
    await client.productColor.createMany({
      data: p.colors.map((c: any, i: number) => ({
        productId: row.id,
        name: c.name,
        hex: c.hex,
        image: c.image,
        backImage: c.backImage ?? null,
        chestImage: c.chestImage ?? null,
        detailImage: c.detailImage ?? null,
        image4: c.image4 ?? null,
        image5: c.image5 ?? null,
        sortOrder: i,
      })),
    });

    await client.productQtyDiscount.deleteMany({ where: { productId: row.id } });
    await client.productQtyDiscount.createMany({
      data: p.qtyDiscounts.map((t: any) => ({
        productId: row.id,
        minQty: t.minQty,
        offPct: t.offPct,
      })),
    });

    const realSlugs = p.collections.filter((s: string) => !(VIRTUAL_SLUGS as readonly string[]).includes(s));
    await client.productCollection.deleteMany({ where: { productId: row.id } });
    for (const [ci, slug] of realSlugs.entries()) {
      const collectionId = collectionIdBySlug.get(slug);
      if (!collectionId) {
        console.warn(`SKIP join ${p.slug} -> ${slug}: unknown collection`);
        continue;
      }
        await client.productCollection.create({
          data: { productId: row.id, collectionId, sortOrder: ci },
        });
      }
    }

  // Seed or preserve Eco Blend as Draft product without touching AeroSoft images or overwriting edited fields
  const ecoExisting = await client.product.findUnique({ where: { slug: "eco-blend" } });
  if (!ecoExisting) {
    const ecoRow = await client.product.create({
      data: {
        id: "p-eco-blend",
        slug: "eco-blend",
        name: "ECO BLEND",
        sku: "TZ-ECO-BLEND-DRAFT",
        inventory: 0,
        customizable: true,
        description: "Eco Blend Apparel — Draft listing awaiting verified product images, colourways, and specifications.",
        fit: "Regular Fit",
        fabric: "Eco Blend Fabric",
        gsm: 200,
        mrp: 999,
        price: 599,
        sizes: ["S", "M", "L", "XL", "XXL"],
        features: ["Eco Blend Sustainable Jersey", "Customization Ready"],
        isNew: false,
        bestSeller: false,
        megaSale: false,
        isActive: false,
        sortOrder: 99,
        ordersDelivered: 0,
      },
    });
    await client.productColor.create({
      data: {
        id: "pc-eco-blend-draft",
        productId: ecoRow.id,
        name: "Draft Placeholder",
        hex: "#D4D4D8",
        image: "/products/eco-blend-draft.svg",
        sortOrder: 0,
      },
    });
  }

  // remove products not in seed (keep eco-blend)
  const allowedProductSlugs = [...products.map((p) => p.slug), "eco-blend"];
  await client.product.deleteMany({
    where: {
      slug: { notIn: allowedProductSlugs },
    },
  });

  // fabrics
  for (const [i, f] of fabrics.entries()) {
    await client.fabric.upsert({
      where: { key: f.key },
      update: {
        name: f.name,
        description: f.description,
        fit: f.fit,
        highlights: f.highlights,
        image: f.image,
        sortOrder: i,
        deletedAt: null,
      },
      create: {
        key: f.key,
        name: f.name,
        description: f.description,
        fit: f.fit,
        highlights: f.highlights,
        image: f.image,
        sortOrder: i,
      },
    });
  }

  // reviews
  for (const [i, r] of reviews.entries()) {
    const id = `seed-review-${i}`;
    await (client.review as any).upsert({
      where: { id },
      update: {
        stars: r.stars,
        quote: r.quote,
        author: r.author,
        productName: r.product,
        customerImage: (r as any).image ?? null,
        isPublished: true,
        sortOrder: i,
        deletedAt: null,
      },
      create: {
        id,
        stars: r.stars,
        quote: r.quote,
        author: r.author,
        productName: r.product,
        customerImage: (r as any).image ?? null,
        isPublished: true,
        sortOrder: i,
      },
    });
  }

  // admin users
  const adminUsers = [
    { email: "teeszoneindia@gmail.com", name: "Admin", password: "teeszone@2025" },
    { email: "vijayadarshini@teeszone.in", name: "Vijayadarshini", password: "tees@2026" },
    { email: "archana@teeszone.in", name: "Archana", password: "tees@2026" },
    { email: "vasuki@zavyx.in", name: "Vasuki", password: "tees@2026" },
  ];

  for (const admin of adminUsers) {
    const passwordHash = await hashPassword(admin.password);
    await client.user.upsert({
      where: { email: admin.email },
      update: {
        passwordHash,
        role: "ADMIN",
        deletedAt: null,
      },
      create: {
        email: admin.email,
        name: admin.name,
        passwordHash,
        role: "ADMIN",
      },
    });
  }

  // logo colours (12 initial palette colours)
  const initialLogoColors = [
    { colorName: "Red", colorCode: "#B00020", displayOrder: 1 },
    { colorName: "Blue", colorCode: "#1565C0", displayOrder: 2 },
    { colorName: "Green", colorCode: "#008000", displayOrder: 3 },
    { colorName: "Black", colorCode: "#000000", displayOrder: 4 },
    { colorName: "White", colorCode: "#FFFFFF", displayOrder: 5 },
    { colorName: "Orange", colorCode: "#FF9800", displayOrder: 6 },
    { colorName: "Purple", colorCode: "#800080", displayOrder: 7 },
    { colorName: "Yellow", colorCode: "#FFC107", displayOrder: 8 },
    { colorName: "Cyan", colorCode: "#00BCD4", displayOrder: 9 },
    { colorName: "Pink", colorCode: "#FF69B4", displayOrder: 10 },
    { colorName: "Grey", colorCode: "#808080", displayOrder: 11 },
    { colorName: "Brown", colorCode: "#795548", displayOrder: 12 },
  ];

  for (const lc of initialLogoColors) {
    const existing = await client.logoColor.findFirst({
      where: { colorCode: lc.colorCode, isDeleted: false },
    });
    if (!existing) {
      await client.logoColor.create({
        data: {
          colorName: lc.colorName,
          colorCode: lc.colorCode,
          displayOrder: lc.displayOrder,
          isActive: true,
          isDeleted: false,
        },
      });
    }
  }

  // 4-view T-shirt colours & Polo Tipping settings/palette
  await tshirtColorService.ensureSeededIfEmpty();
  await tippingService.ensureSeeded();

  // summary
  const counts = {
    users: await client.user.count(),
    segments: await client.segment.count(),
    groups: await client.segmentGroup.count(),
    collections: await client.collection.count(),
    products: await client.product.count(),
    colors: await client.productColor.count(),
    logoColors: await client.logoColor.count(),
    tshirtColors: await client.tshirtColor.count(),
    tshirtColorImages: await client.tshirtColorImage.count(),
    qtyDiscounts: await client.productQtyDiscount.count(),
    productCollections: await client.productCollection.count(),
    fabrics: await client.fabric.count(),
    reviews: await client.review.count(),
  };
  console.log("Seed complete:", counts);
}

main()
  .then(async () => {
    await client.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await client.$disconnect();
    process.exit(1);
  });
