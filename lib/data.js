// Layyah Food Delivery — areas, categories, helpers, demo seed data.
// Coordinates/fees match the web prototype (ts-spaces/layyah-food-delivery).

export const AREAS = [
  { id: 'layyah-city', name: 'Layyah City', lat: 30.96528, lng: 70.94389 },
  { id: 'chowk-azam', name: 'Chowk Azam', lat: 30.96367, lng: 71.21002 },
  { id: 'fateh-pur', name: 'Fateh Pur', lat: 31.17806, lng: 71.2075 },
  { id: 'karor', name: 'Karor Lal Esan', lat: 31.22583, lng: 70.95083 },
  { id: 'chaubara', name: 'Chaubara', lat: 30.90291, lng: 71.51288 },
  { id: 'jaman-shah', name: 'Jaman Shah', lat: 30.87125, lng: 70.93892 },
];

const U = (id) =>
  'https://images.unsplash.com/' + id + '?w=900&q=80&auto=format&fit=crop';

// Real food photography (Unsplash, verified live 2026-12-15).
export const PHOTOS = {
  hero: U('photo-1504674900247-0877df9cc836'),
  biryani: U('photo-1589302168068-964664d93dc0'),
  rice: U('photo-1512058564366-18510be2db19'),
  burger: U('photo-1568901346375-23c9450c58cd'),
  fries: U('photo-1541592106381-b31e9677c0e5'),
  pizza: U('photo-1513104890138-7c749659a591'),
  pizza2: U('photo-1565299624946-b28f40a0ae38'),
  pasta: U('photo-1621996346565-e3dbc646d9a9'),
  bbq: U('photo-1555939594-58d7cb561ad1'),
  tikka: U('photo-1599487488170-d11ec9c172f0'),
  curry: U('photo-1565557623262-b51c2513a641'),
  butterChicken: U('photo-1606491956689-2ea866880c84'),
  samosa: U('photo-1601050690597-df0568f70950'),
  shawarma: U('photo-1529006557810-274b9b2fc783'),
  sweets: U('photo-1551024506-0bccd828d307'),
  cake: U('photo-1565958011703-44f9829ba187'),
  dessert: U('photo-1488477181946-6428a0291777'),
  chai: U('photo-1541167760496-1628856ab772'),
  grocery: U('photo-1542838132-92c53300491e'),
  milk: U('photo-1550583724-b2692b85b150'),
  honey: U('photo-1587049352846-4a222e784d38'),
  pharmacy: U('photo-1587854692152-cbe660dbde88'),
  restaurant: U('photo-1517248135467-4c7edcad34c4'),
  restaurant2: U('photo-1552566626-52f8b828add9'),
  plated: U('photo-1546833999-b9f581a1996d'),
};

export const CATEGORIES = [
  { id: 'food', name: 'Food', icon: 'fast-food-outline', photo: PHOTOS.curry },
  { id: 'grocery', name: 'Grocery', icon: 'basket-outline', photo: PHOTOS.grocery },
  { id: 'medicine', name: 'Medicine', icon: 'medkit-outline', photo: PHOTOS.pharmacy },
  { id: 'sweets', name: 'Sweets', icon: 'ice-cream-outline', photo: PHOTOS.sweets },
];

export const PAYMENT_METHODS = [
  { id: 'cash', name: 'Cash on Delivery', icon: 'cash-outline' },
  { id: 'easypaisa', name: 'Easypaisa', icon: 'phone-portrait-outline' },
  { id: 'jazzcash', name: 'JazzCash', icon: 'card-outline' },
];

// Owner support line (Call + WhatsApp buttons in Help & support).
export const SUPPORT_NUMBER = '03706508036';
export const SUPPORT_WHATSAPP = '923706508036';

// Interim manual payment account shown at checkout for Easypaisa/JazzCash.
// Customers send the total here and enter their transaction ID; the shop
// verifies it manually. No payment gateway is faked.
export const PAYMENT_ACCOUNT = { number: '03706508036', name: 'Moazim Umair' };

/** Average rating + count for a shop from customer ratings. */
export function shopRatingInfo(ratings, shop) {
  const list = (ratings || []).filter((r) => r.shopId === shop.id);
  if (!list.length) return { avg: shop.rating || 0, count: 0 };
  const avg = list.reduce((sum, r) => sum + (r.stars || 0), 0) / list.length;
  return { avg: Math.round(avg * 10) / 10, count: list.length };
}

export function areaById(id) {
  return AREAS.find((a) => a.id === id) || AREAS[0];
}

export function distanceKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return Math.max(0.5, 2 * R * Math.asin(Math.sqrt(s)));
}

/** Shop base fee covers first 2 km, then Rs 30/km, rounded to nearest Rs 10. */
export function deliveryFee(baseFee, km) {
  const base = baseFee || 100;
  if (km == null) return base;
  return Math.round((base + Math.max(0, km - 2) * 30) / 10) * 10;
}

/** ~15 min cooking + bike travel (matches web prototype). */
export function etaMinutes(km) {
  return Math.round(15 + km * 2.5);
}

export function rs(n) {
  return 'Rs ' + Number(n || 0).toLocaleString('en-PK');
}

export const ORDER_STEPS = ['Placed', 'Accepted', 'Preparing', 'On the way', 'Delivered'];

let seedCounter = 100;
export function newId(prefix) {
  seedCounter += 1;
  return prefix + '-' + Date.now().toString(36) + seedCounter;
}

/** Photo for a shop: explicit photo, else by category/name keyword. */
export function shopPhoto(shop) {
  if (shop.photo) return shop.photo;
  const n = (shop.name || '').toLowerCase();
  if (n.includes('biryani')) return PHOTOS.biryani;
  if (n.includes('burger')) return PHOTOS.burger;
  if (n.includes('pizza')) return PHOTOS.pizza;
  if (n.includes('pharmacy') || n.includes('medical')) return PHOTOS.pharmacy;
  if (n.includes('sweet') || n.includes('bakers')) return PHOTOS.sweets;
  if (n.includes('mart') || n.includes('grocery')) return PHOTOS.grocery;
  const cat = CATEGORIES.find((c) => c.id === shop.category);
  return cat ? cat.photo : PHOTOS.restaurant;
}

/** Photo for a menu item by name keyword. */
export function itemPhoto(item) {
  if (item.photo) return item.photo;
  const n = (item.name || '').toLowerCase();
  if (n.includes('biryani')) return PHOTOS.biryani;
  if (n.includes('pulao') || n.includes('rice') || n.includes('zarda')) return PHOTOS.rice;
  if (n.includes('burger') || n.includes('zinger')) return PHOTOS.burger;
  if (n.includes('pizza')) return PHOTOS.pizza;
  if (n.includes('pasta')) return PHOTOS.pasta;
  if (n.includes('tikka') || n.includes('kebab') || n.includes('bbq')) return PHOTOS.bbq;
  if (n.includes('wing')) return PHOTOS.tikka;
  if (n.includes('shawarma') || n.includes('wrap')) return PHOTOS.shawarma;
  if (n.includes('sandwich')) return PHOTOS.plated;
  if (n.includes('fries')) return PHOTOS.fries;
  if (n.includes('samosa')) return PHOTOS.samosa;
  if (n.includes('cake')) return PHOTOS.cake;
  if (n.includes('jamun') || n.includes('barfi') || n.includes('jalebi') || n.includes('mith')) return PHOTOS.sweets;
  if (n.includes('milk')) return PHOTOS.milk;
  if (n.includes('honey')) return PHOTOS.honey;
  if (n.includes('chai') || n.includes('tea') || n.includes('coffee')) return PHOTOS.chai;
  if (n.includes('paracetamol') || n.includes('tablet') || n.includes('ors') || n.includes('vitamin') || n.includes('bandage')) return PHOTOS.pharmacy;
  if (n.includes('egg') || n.includes('bread') || n.includes('oil') || n.includes('sugar')) return PHOTOS.grocery;
  return PHOTOS.plated;
}

// ─── DEMO seed data (no longer seeded into production state) ────────────────
// Kept only as reference/test fixtures. freshDb() in App.js starts with zero
// shops so real shops register themselves; demo shops found in old local or
// cloud data are filtered out on load.
export function seedShops() {
  return [
    {
      id: 'demo-shop-1', demo: true, ownerPhone: '+923000000001', name: 'Thal Biryani House (Demo)',
      category: 'food', areaId: 'layyah-city', address: 'Main Bazaar, Layyah City',
      rating: 4.8, open: true, minOrder: 250, baseFee: 100, radiusKm: 8, verified: true,
      tagline: 'Chicken biryani, pulao and BBQ', photo: PHOTOS.biryani,
    },
    {
      id: 'demo-shop-2', demo: true, ownerPhone: '+923000000002', name: 'Layyah Burger Point (Demo)',
      category: 'food', areaId: 'layyah-city', address: 'College Road, Layyah City',
      rating: 4.6, open: true, minOrder: 300, baseFee: 100, radiusKm: 6, verified: true,
      tagline: 'Burgers, shawarma and fries', photo: PHOTOS.burger,
    },
    {
      id: 'demo-shop-3', demo: true, ownerPhone: '+923000000003', name: 'Chowk Azam Pizza & Fast Food (Demo)',
      category: 'food', areaId: 'chowk-azam', address: 'Multan Road, Chowk Azam',
      rating: 4.7, open: true, minOrder: 400, baseFee: 120, radiusKm: 10, verified: true,
      tagline: 'Pizza, wings and pasta', photo: PHOTOS.pizza,
    },
    {
      id: 'demo-shop-4', demo: true, ownerPhone: '+923000000004', name: 'Fresh Mart Grocery (Demo)',
      category: 'grocery', areaId: 'layyah-city', address: 'Kachehri Road, Layyah City',
      rating: 4.5, open: true, minOrder: 200, baseFee: 80, radiusKm: 7, verified: true,
      tagline: 'Daily groceries and essentials', photo: PHOTOS.grocery,
    },
    {
      id: 'demo-shop-5', demo: true, ownerPhone: '+923000000005', name: 'City Pharmacy Layyah (Demo)',
      category: 'medicine', areaId: 'layyah-city', address: 'Hospital Road, Layyah City',
      rating: 4.9, open: true, minOrder: 150, baseFee: 80, radiusKm: 9, verified: true,
      tagline: 'Medicine and health essentials', photo: PHOTOS.pharmacy,
    },
    {
      id: 'demo-shop-6', demo: true, ownerPhone: '+923000000006', name: 'Rehmat Sweets & Bakers (Demo)',
      category: 'sweets', areaId: 'fateh-pur', address: 'Main Chowk, Fateh Pur',
      rating: 4.7, open: true, minOrder: 200, baseFee: 100, radiusKm: 12, verified: true,
      tagline: 'Mithaas, cakes and bakery items', photo: PHOTOS.sweets,
    },
  ];
}

export function seedMenu() {
  const m = (shopId, name, price, desc, popular) => ({
    id: newId('item'), shopId, name, price, desc, popular: !!popular, available: true,
  });
  return [
    m('demo-shop-1', 'Chicken Biryani (Full)', 350, 'Spicy chicken biryani with raita', true),
    m('demo-shop-1', 'Chicken Pulao', 320, 'Traditional pulao with shami kebab'),
    m('demo-shop-1', 'Chicken Tikka (Leg)', 280, 'Charcoal grilled tikka'),
    m('demo-shop-1', 'Seekh Kebab (4 pcs)', 400, 'Beef seekh kebab with naan'),
    m('demo-shop-1', 'Zarda (Sweet Rice)', 150, 'Sweet rice with dry fruit'),
    m('demo-shop-2', 'Zinger Burger', 380, 'Crispy chicken burger with fries', true),
    m('demo-shop-2', 'Chicken Shawarma', 220, 'Garlic sauce shawarma'),
    m('demo-shop-2', 'Loaded Fries', 300, 'Cheese and chicken loaded fries'),
    m('demo-shop-2', 'Club Sandwich', 350, 'Triple layer chicken sandwich'),
    m('demo-shop-3', 'Chicken Tikka Pizza (Medium)', 950, 'Loaded tikka pizza', true),
    m('demo-shop-3', 'Chicken Wings (6 pcs)', 450, 'Spicy wings with dip'),
    m('demo-shop-3', 'Chicken Pasta', 550, 'Creamy white sauce pasta'),
    m('demo-shop-4', 'Milk 1 Litre', 220, 'Fresh packed milk', true),
    m('demo-shop-4', 'Bread (Large)', 140, 'Fresh bakery bread'),
    m('demo-shop-4', 'Eggs (12 pcs)', 360, 'Farm eggs dozen'),
    m('demo-shop-4', 'Cooking Oil 1 Litre', 550, 'Banaspati cooking oil'),
    m('demo-shop-4', 'Sugar 1 kg', 180, 'White sugar'),
    m('demo-shop-5', 'Paracetamol (Strip)', 60, 'Pain relief tablets', true),
    m('demo-shop-5', 'ORS Sachet (Pack of 5)', 150, 'Oral rehydration salts'),
    m('demo-shop-5', 'Vitamin C Tablets', 250, 'Immunity support'),
    m('demo-shop-5', 'Bandage Roll', 100, 'First aid bandage'),
    m('demo-shop-6', 'Gulab Jamun (500g)', 550, 'Fresh gulab jamun', true),
    m('demo-shop-6', 'Barfi (500g)', 600, 'Milk barfi'),
    m('demo-shop-6', 'Chocolate Cake (1 lb)', 900, 'Fresh cream cake'),
    m('demo-shop-6', 'Jalebi (500g)', 400, 'Crispy hot jalebi'),
  ];
}
