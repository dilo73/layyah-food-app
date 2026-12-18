import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
// expo-firebase-recaptcha removed: its expo-firebase-core native module breaks the Gradle build.
// Demo OTP mode does not need it; re-add a compatible verifier when real SMS OTP is enabled.
const FirebaseRecaptchaVerifierModal = () => null;
import {
  FIREBASE_CONFIG,
  FIREBASE_CONNECTED,
  PHONE_AUTH_ENABLED,
  isValidPkMobile,
  normalizePhone,
  sendOtp,
  verifyOtp,
} from './lib/auth';
import {
  AREAS,
  CATEGORIES,
  ORDER_STEPS,
  PAYMENT_METHODS,
  PHOTOS,
  areaById,
  deliveryFee,
  distanceKm,
  etaMinutes,
  itemPhoto,
  newId,
  rs,
  seedMenu,
  seedShops,
  shopPhoto,
} from './lib/data';
import { pushAll, subscribeCloud, syncDiff } from './lib/cloud';

// Light theme: white/cream surfaces, deep-red brand accents, gold highlights.
const C = {
  brand: '#9E1B32',
  brandDark: '#7A1020',
  gold: '#C9A227',
  cream: '#FFFBF7',
  card: '#FFFFFF',
  ink: '#2B1A1E',
  muted: '#8A7378',
  line: '#F0E2DC',
  green: '#1E7A46',
  red: '#C0392B',
  chip: '#FDF1EA',
};

const DB_KEY = 'layyah-food-db-v1';

function freshDb() {
  return {
    users: {}, // phone -> {phone, name, role, shopId?, rider?}
    shops: seedShops(),
    menu: seedMenu(),
    orders: [],
    favourites: {}, // phone -> [shopId]
    addresses: {}, // phone -> [{id,label,text,areaId}]
    supportNumber: '',
    supportMessages: [],
    demoRemoved: false,
  };
}

async function loadDb() {
  try {
    const raw = await AsyncStorage.getItem(DB_KEY);
    if (raw) return { ...freshDb(), ...JSON.parse(raw) };
  } catch (e) {}
  return freshDb();
}

async function saveDb(db) {
  try {
    await AsyncStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch (e) {}
}

function Btn({ title, onPress, style, textStyle, disabled, icon }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        s.btn,
        disabled && s.btnDisabled,
        pressed && { opacity: 0.85 },
        style,
      ]}
    >
      {icon ? <Ionicons name={icon} size={18} color="#fff" style={{ marginRight: 8 }} /> : null}
      <Text style={[s.btnText, textStyle]}>{title}</Text>
    </Pressable>
  );
}

function Field({ label, ...props }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput {...props} style={s.input} placeholderTextColor="#B79BA0" />
    </View>
  );
}

function Chip({ title, active, onPress, icon }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && s.chipActive]}>
      {icon ? (
        <Ionicons name={icon} size={15} color={active ? '#fff' : C.brand} style={{ marginRight: 5 }} />
      ) : null}
      <Text style={[s.chipText, active && { color: '#fff' }]}>{title}</Text>
    </Pressable>
  );
}

function Stars({ rating }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Ionicons name="star" size={14} color={C.gold} />
      <Text style={{ marginLeft: 3, color: C.ink, fontWeight: '700', fontSize: 13 }}>
        {Number(rating || 0).toFixed(1)}
      </Text>
    </View>
  );
}

function Header({ title, subtitle, right }) {
  return (
    <View style={s.header}>
      <View style={{ flex: 1 }}>
        <Text style={s.headerTitle}>{title}</Text>
        {subtitle ? <Text style={s.headerSub}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

function Empty({ icon, title, sub }) {
  return (
    <View style={s.empty}>
      <Ionicons name={icon} size={44} color={C.gold} />
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptySub}>{sub}</Text>
    </View>
  );
}

// ───────────────────────────── Auth ─────────────────────────────

function AuthScreen({ db, setDb, onLogin }) {
  const [step, setStep] = useState('phone'); // phone | otp | profile
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [demoCode, setDemoCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [role, setRole] = useState('customer');
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [shopCat, setShopCat] = useState('food');
  const [shopArea, setShopArea] = useState('layyah-city');
  const [shopAddress, setShopAddress] = useState('');
  const [bike, setBike] = useState('');
  const [area, setArea] = useState('layyah-city');
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const fullPhone = normalizePhone(phone);

  async function requestCode() {
    if (!isValidPkMobile(phone)) {
      Alert.alert('Invalid number', 'Enter a valid Pakistani mobile number, e.g. 0300 1234567.');
      return;
    }
    setBusy(true);
    try {
      const res = await sendOtp(fullPhone);
      if (res.mode === 'demo') setDemoCode(res.demoCode);
      setStep('otp');
      setResendIn(30);
    } catch (e) {
      Alert.alert('Could not send code', 'Please try again.');
    }
    setBusy(false);
  }

  async function confirmCode() {
    setBusy(true);
    const ok = await verifyOtp(fullPhone, code.trim());
    setBusy(false);
    if (!ok) {
      Alert.alert('Wrong code', 'The OTP code is incorrect. Please check and try again.');
      return;
    }
    const existing = db.users[fullPhone];
    if (existing) {
      onLogin(existing);
    } else {
      setStep('profile');
    }
  }

  function completeProfile() {
    if (!name.trim()) return Alert.alert('Name required', 'Please enter your name.');
    const user = { phone: fullPhone, name: name.trim(), role, areaId: area };
    const next = { ...db, users: { ...db.users } };
    if (role === 'shop') {
      if (!shopName.trim()) return Alert.alert('Shop name required', 'Please enter your shop name.');
      const shop = {
        id: newId('shop'), ownerPhone: fullPhone, name: shopName.trim(),
        category: shopCat, areaId: shopArea,
        address: shopAddress.trim() || areaById(shopArea).name,
        rating: 5.0, open: true, minOrder: 200, baseFee: 100, radiusKm: 8, verified: false,
        tagline: 'New shop on Layyah Food Delivery',
      };
      next.shops = [...db.shops, shop];
      user.shopId = shop.id;
    }
    if (role === 'rider') {
      if (!bike.trim()) return Alert.alert('Bike number required', 'Please enter your bike number.');
      user.rider = { bike: bike.trim().toUpperCase(), online: false, verified: false, earnings: 0 };
    }
    next.users[fullPhone] = user;
    setDb(next);
    onLogin(user);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.authWrap}>
        <View style={s.logoBadge}>
          <Ionicons name="bicycle" size={40} color="#fff" />
        </View>
        <Text style={s.appName}>Layyah Food Delivery</Text>
        <Text style={s.appTag}>Food, grocery, medicine & sweets — delivered in Layyah</Text>

        <View style={s.card}>
          {step === 'phone' && (
            <>
              <Text style={s.cardTitle}>Login / Register</Text>
              <Text style={s.cardSub}>Enter your mobile number. We will send you a one-time code.</Text>
              <Field
                label="Mobile number"
                placeholder="0300 1234567"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={setPhone}
              />
              <Btn title={busy ? 'Sending…' : 'Send OTP code'} onPress={requestCode} disabled={busy} icon="chatbubble-ellipses-outline" />
              <Text style={s.modeNote}>
                {PHONE_AUTH_ENABLED
                  ? 'Real SMS OTP via Firebase'
                  : 'Demo mode: OTP code is shown on screen (real SMS starts after Firebase Phone sign-in is enabled)'}
              </Text>
            </>
          )}

          {step === 'otp' && (
            <>
              <Text style={s.cardTitle}>Enter OTP code</Text>
              <Text style={s.cardSub}>Code sent to {fullPhone}</Text>
              {demoCode ? (
                <View style={s.demoBox}>
                  <Text style={s.demoLabel}>Demo OTP code (test mode)</Text>
                  <Text style={s.demoCode}>{demoCode}</Text>
                </View>
              ) : null}
              <Field
                label="6-digit code"
                placeholder="••••••"
                keyboardType="number-pad"
                maxLength={6}
                value={code}
                onChangeText={setCode}
              />
              <Btn title={busy ? 'Verifying…' : 'Verify & continue'} onPress={confirmCode} disabled={busy} icon="checkmark-circle-outline" />
              <Pressable onPress={resendIn > 0 ? null : requestCode} style={{ marginTop: 14, alignItems: 'center' }}>
                <Text style={{ color: resendIn > 0 ? C.muted : C.brand, fontWeight: '700' }}>
                  {resendIn > 0 ? 'Resend code in ' + resendIn + 's' : 'Resend code'}
                </Text>
              </Pressable>
              <Pressable onPress={() => setStep('phone')} style={{ marginTop: 8, alignItems: 'center' }}>
                <Text style={{ color: C.muted }}>Change number</Text>
              </Pressable>
            </>
          )}

          {step === 'profile' && (
            <>
              <Text style={s.cardTitle}>Complete your profile</Text>
              <Text style={s.cardSub}>Choose how you want to use the app.</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
                <Chip title="Customer" icon="person-outline" active={role === 'customer'} onPress={() => setRole('customer')} />
                <Chip title="Shop" icon="storefront-outline" active={role === 'shop'} onPress={() => setRole('shop')} />
                <Chip title="Rider" icon="bicycle-outline" active={role === 'rider'} onPress={() => setRole('rider')} />
              </View>
              <Field label="Your name" placeholder="Full name" value={name} onChangeText={setName} />
              <Text style={s.label}>Your area</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                {AREAS.map((a) => (
                  <Chip key={a.id} title={a.name} active={area === a.id} onPress={() => setArea(a.id)} />
                ))}
              </ScrollView>
              {role === 'shop' && (
                <>
                  <Field label="Shop / restaurant name" placeholder="e.g. Thal Biryani House" value={shopName} onChangeText={setShopName} />
                  <Text style={s.label}>Shop category</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                    {CATEGORIES.map((c) => (
                      <Chip key={c.id} title={c.name} icon={c.icon} active={shopCat === c.id} onPress={() => setShopCat(c.id)} />
                    ))}
                  </View>
                  <Text style={s.label}>Shop area</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                    {AREAS.map((a) => (
                      <Chip key={a.id} title={a.name} active={shopArea === a.id} onPress={() => setShopArea(a.id)} />
                    ))}
                  </ScrollView>
                  <Field label="Shop address" placeholder="Street / bazaar name" value={shopAddress} onChangeText={setShopAddress} />
                </>
              )}
              {role === 'rider' && (
                <Field label="Bike number" placeholder="e.g. LYK 1234" value={bike} onChangeText={setBike} autoCapitalize="characters" />
              )}
              <Btn title="Create account" onPress={completeProfile} icon="rocket-outline" />
            </>
          )}
        </View>
        <Text style={s.footNote}>By continuing you agree to use the app fairly. Cash, Easypaisa & JazzCash accepted.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ───────────────────────────── Customer ─────────────────────────────

function ShopCard({ shop, km, isFav, onPress, onFav }) {
  const fee = deliveryFee(shop.baseFee, km);
  const eta = etaMinutes(km);
  const tooFar = km > (shop.radiusKm || 8);
  return (
    <Pressable onPress={onPress} style={[s.shopCard, (!shop.open || tooFar) && { opacity: 0.65 }]}>
      <Image source={{ uri: shopPhoto(shop) }} style={s.shopThumb} resizeMode="cover" />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={s.shopName} numberOfLines={1}>{shop.name}</Text>
          {shop.verified ? <Ionicons name="shield-checkmark" size={15} color={C.green} style={{ marginLeft: 5 }} /> : null}
          {shop.demo ? (
            <View style={s.demoBadge}><Text style={s.demoBadgeText}>DEMO</Text></View>
          ) : null}
        </View>
        <Text style={s.shopTag} numberOfLines={1}>{shop.tagline}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
          <Stars rating={shop.rating} />
          <Text style={s.meta}>  •  {km.toFixed(1)} km  •  {eta} min  •  Fee {rs(fee)}</Text>
        </View>
        <Text style={[s.meta, { marginTop: 2 }]}>
          {shop.open ? (tooFar ? 'Outside delivery radius' : 'Open now') : 'Closed'}  •  Min order {rs(shop.minOrder)}
        </Text>
      </View>
      <Pressable onPress={onFav} hitSlop={10} style={{ padding: 4 }}>
        <Ionicons name={isFav ? 'heart' : 'heart-outline'} size={22} color={isFav ? C.brand : C.muted} />
      </Pressable>
    </Pressable>
  );
}

function CustomerHome({ db, user, custArea, setCustArea, openShop, toggleFav, cloudOk }) {
  const [cat, setCat] = useState('all');
  const [query, setQuery] = useState('');
  const [gpsBusy, setGpsBusy] = useState(false);
  const favs = db.favourites[user.phone] || [];
  const myArea = areaById(custArea);

  async function useGps() {
    setGpsBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Location off', 'Location permission was not granted. Please pick your area manually.');
        setGpsBusy(false);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      let best = AREAS[0];
      let bestKm = Infinity;
      AREAS.forEach((a) => {
        const km = distanceKm({ lat: pos.coords.latitude, lng: pos.coords.longitude }, a);
        if (km < bestKm) { bestKm = km; best = a; }
      });
      setCustArea(best.id);
      Alert.alert('Location set', 'Nearest area selected: ' + best.name);
    } catch (e) {
      Alert.alert('Location unavailable', 'Could not read GPS. Please pick your area manually.');
    }
    setGpsBusy(false);
  }

  const shops = db.shops
    .filter((sh) => cat === 'all' || sh.category === cat)
    .filter((sh) => !query || sh.name.toLowerCase().includes(query.toLowerCase()))
    .map((sh) => ({ shop: sh, km: distanceKm(myArea, areaById(sh.areaId)) }))
    .sort((a, b) => a.km - b.km);

  const hasDemo = db.shops.some((sh) => sh.demo);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
      <View style={s.hero}>
        <Image source={{ uri: PHOTOS.hero }} style={s.heroImg} resizeMode="cover" />
        <View style={s.heroOverlay}>
          <Text style={s.heroTitle}>Assalamualaikum, {user.name.split(' ')[0]}</Text>
          <Text style={s.heroSub}>Fresh food from Layyah's own shops, delivered to your door.</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}>
            <Ionicons name="location" size={16} color={C.brand} />
            <Text style={{ color: C.ink, marginLeft: 4, fontWeight: '800' }}>{myArea.name}</Text>
            <Pressable onPress={useGps} style={s.gpsBtn}>
              {gpsBusy ? <ActivityIndicator size="small" color={C.brand} /> : <Ionicons name="navigate" size={13} color={C.brand} />}
              <Text style={{ color: C.brand, fontSize: 12, fontWeight: '800', marginLeft: 4 }}>Use GPS</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {!cloudOk ? (
        <View style={s.warnBanner}>
          <Ionicons name="cloud-offline-outline" size={16} color="#8A6D1F" />
          <Text style={s.warnText}>Cloud sync is off right now — the app is working on this phone only. Orders will sync when the connection is fixed.</Text>
        </View>
      ) : null}
      {hasDemo ? (
        <View style={s.demoBanner}>
          <Ionicons name="flask-outline" size={16} color={C.brand} />
          <Text style={s.demoBannerText}>Shops marked DEMO are test shops so you can try the full order flow. Real shops appear here as they register.</Text>
        </View>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 12 }}>
        {AREAS.map((a) => (
          <Chip key={a.id} title={a.name} active={custArea === a.id} onPress={() => setCustArea(a.id)} />
        ))}
      </ScrollView>

      <View style={s.searchBox}>
        <Ionicons name="search" size={18} color={C.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search restaurants and shops"
          placeholderTextColor="#B79BA0"
          style={{ flex: 1, marginLeft: 8, color: C.ink }}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 12 }}>
        <Pressable onPress={() => setCat('all')} style={[s.catCard, cat === 'all' && s.catCardActive]}>
          <Image source={{ uri: PHOTOS.hero }} style={s.catImg} resizeMode="cover" />
          <Text style={s.catLabel}>All</Text>
        </Pressable>
        {CATEGORIES.map((c) => (
          <Pressable key={c.id} onPress={() => setCat(c.id)} style={[s.catCard, cat === c.id && s.catCardActive]}>
            <Image source={{ uri: c.photo }} style={s.catImg} resizeMode="cover" />
            <Text style={s.catLabel}>{c.name}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {favs.length > 0 && cat === 'all' && !query ? (
        <Text style={s.section}>Your favourites</Text>
      ) : null}
      {shops.length === 0 ? (
        <Empty icon="storefront-outline" title="No shops found" sub="Try another category or area." />
      ) : (
        shops.map(({ shop, km }) => (
          <ShopCard
            key={shop.id}
            shop={shop}
            km={km}
            isFav={favs.includes(shop.id)}
            onPress={() => openShop(shop)}
            onFav={() => toggleFav(shop.id)}
          />
        ))
      )}
    </ScrollView>
  );
}

function ShopDetail({ db, shop, custArea, cart, setCart, goBack, goCart }) {
  const km = distanceKm(areaById(custArea), areaById(shop.areaId));
  const fee = deliveryFee(shop.baseFee, km);
  const items = db.menu.filter((i) => i.shopId === shop.id);
  const count = Object.values(cart).reduce((a, b) => a + b, 0);
  const subtotal = items.reduce((sum, i) => sum + (cart[i.id] || 0) * i.price, 0);

  function setQty(item, delta) {
    const next = { ...cart };
    const q = (next[item.id] || 0) + delta;
    if (q <= 0) delete next[item.id];
    else next[item.id] = q;
    setCart(next);
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
        <Pressable onPress={goBack} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
          <Ionicons name="arrow-back" size={20} color={C.brand} />
          <Text style={{ color: C.brand, fontWeight: '700', marginLeft: 4 }}>Back</Text>
        </Pressable>
        <View style={s.hero}>
          <Image source={{ uri: shopPhoto(shop) }} style={s.heroImg} resizeMode="cover" />
          <View style={s.heroOverlay}>
            <Text style={s.heroTitle}>{shop.name}</Text>
            <Text style={s.heroSub}>{shop.tagline}</Text>
            <Text style={[s.heroSub, { marginTop: 6 }]}>
              {shop.address}  •  {km.toFixed(1)} km  •  {etaMinutes(km)} min  •  Delivery {rs(fee)}
            </Text>
            <Text style={s.heroSub}>Minimum order {rs(shop.minOrder)}  •  {shop.open ? 'Open now' : 'Closed'}{shop.demo ? '  •  Demo shop (test)' : ''}</Text>
          </View>
        </View>
        <Text style={s.section}>Menu</Text>
        {items.length === 0 ? (
          <Empty icon="restaurant-outline" title="Menu coming soon" sub="This shop has not added items yet." />
        ) : (
          items.map((item) => (
            <View key={item.id} style={s.menuRow}>
              <Image source={{ uri: itemPhoto(item) }} style={s.menuThumb} resizeMode="cover" />
              <View style={{ flex: 1 }}>
                <Text style={s.menuName}>{item.name}{item.popular ? '  ★' : ''}</Text>
                <Text style={s.shopTag}>{item.desc}</Text>
                <Text style={s.price}>{rs(item.price)}</Text>
                {!item.available ? <Text style={{ color: C.red, fontSize: 12, fontWeight: '700' }}>Unavailable</Text> : null}
              </View>
              <View style={s.qtyBox}>
                <Pressable onPress={() => setQty(item, -1)} style={s.qtyBtn}><Text style={s.qtyBtnText}>−</Text></Pressable>
                <Text style={s.qtyNum}>{cart[item.id] || 0}</Text>
                <Pressable onPress={() => item.available && shop.open && setQty(item, 1)} style={s.qtyBtn}><Text style={s.qtyBtnText}>+</Text></Pressable>
              </View>
            </View>
          ))
        )}
      </ScrollView>
      {count > 0 && (
        <View style={s.bottomBar}>
          <View>
            <Text style={{ color: C.muted, fontSize: 12 }}>{count} item(s)</Text>
            <Text style={{ color: C.ink, fontWeight: '800', fontSize: 17 }}>{rs(subtotal)}</Text>
          </View>
          <Btn title="View cart" onPress={goCart} style={{ flex: 1, marginLeft: 14 }} icon="cart-outline" />
        </View>
      )}
    </View>
  );
}

function Checkout({ db, user, shop, custArea, cart, setCart, placeOrder, goBack }) {
  const [payment, setPayment] = useState('cash');
  const [addressText, setAddressText] = useState('');
  const [note, setNote] = useState('');
  const saved = db.addresses[user.phone] || [];
  const km = distanceKm(areaById(custArea), areaById(shop.areaId));
  const fee = deliveryFee(shop.baseFee, km);
  const lines = db.menu
    .filter((i) => i.shopId === shop.id && cart[i.id])
    .map((i) => ({ item: i, qty: cart[i.id] }));
  const subtotal = lines.reduce((s2, l) => s2 + l.item.price * l.qty, 0);
  const total = subtotal + fee;
  const belowMin = subtotal < shop.minOrder;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <Pressable onPress={goBack} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
        <Ionicons name="arrow-back" size={20} color={C.brand} />
        <Text style={{ color: C.brand, fontWeight: '700', marginLeft: 4 }}>Back to menu</Text>
      </Pressable>
      <Text style={s.cardTitle}>Checkout — {shop.name}</Text>
      <View style={s.card}>
        {lines.map(({ item, qty }) => (
          <View key={item.id} style={s.lineRow}>
            <Text style={{ flex: 1, color: C.ink }}>{item.name} × {qty}</Text>
            <Text style={{ fontWeight: '700', color: C.ink }}>{rs(item.price * qty)}</Text>
          </View>
        ))}
        <View style={s.lineRow}><Text style={{ flex: 1, color: C.muted }}>Delivery fee ({km.toFixed(1)} km)</Text><Text>{rs(fee)}</Text></View>
        <View style={[s.lineRow, { borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }]}>
          <Text style={{ flex: 1, fontWeight: '800', color: C.ink }}>Total</Text>
          <Text style={{ fontWeight: '800', color: C.brand, fontSize: 17 }}>{rs(total)}</Text>
        </View>
        {belowMin ? (
          <Text style={{ color: C.red, marginTop: 8, fontWeight: '700' }}>
            Minimum order is {rs(shop.minOrder)}. Add {rs(shop.minOrder - subtotal)} more.
          </Text>
        ) : null}
      </View>

      <Text style={s.section}>Delivery address</Text>
      {saved.map((a) => (
        <Pressable key={a.id} onPress={() => setAddressText(a.text)} style={s.savedAddr}>
          <Ionicons name="home-outline" size={16} color={C.brand} />
          <Text style={{ marginLeft: 8, color: C.ink }}>{a.label}: {a.text}</Text>
        </Pressable>
      ))}
      <Field label="Address (house / street / mohalla)" placeholder="e.g. House 12, Street 3, Near Jamia Masjid" value={addressText} onChangeText={setAddressText} />
      <Text style={[s.meta, { marginBottom: 12 }]}>Area: {areaById(custArea).name}  •  Estimated delivery {etaMinutes(km)} min</Text>
      <Field label="Note for rider (optional)" placeholder="e.g. Call on arrival" value={note} onChangeText={setNote} />

      <Text style={s.section}>Payment method</Text>
      {PAYMENT_METHODS.map((p) => (
        <Pressable key={p.id} onPress={() => setPayment(p.id)} style={[s.payRow, payment === p.id && s.payRowActive]}>
          <Ionicons name={p.icon} size={20} color={C.brand} />
          <Text style={{ flex: 1, marginLeft: 10, color: C.ink, fontWeight: '600' }}>{p.name}</Text>
          <Ionicons name={payment === p.id ? 'radio-button-on' : 'radio-button-off'} size={20} color={C.brand} />
        </Pressable>
      ))}

      <Btn
        title="Place order"
        icon="bag-check-outline"
        disabled={belowMin || lines.length === 0}
        onPress={() => {
          if (!addressText.trim()) return Alert.alert('Address required', 'Please enter your delivery address.');
          placeOrder({
            shopId: shop.id,
            lines: lines.map((l) => ({ itemId: l.item.id, name: l.item.name, price: l.item.price, qty: l.qty })),
            subtotal, fee, total, payment,
            address: addressText.trim(), areaId: custArea, note: note.trim(),
          });
          setCart({});
        }}
        style={{ marginTop: 16 }}
      />
    </ScrollView>
  );
}

function TrackingView({ order, db }) {
  const stepIdx = Math.max(0, ORDER_STEPS.indexOf(order.status));
  const riderUser = order.riderPhone ? db.users[order.riderPhone] : null;
  return (
    <View>
      <View style={s.trackBar}>
        {ORDER_STEPS.map((st, i) => (
          <View key={st} style={{ flex: 1, alignItems: 'center' }}>
            <View style={[s.trackDot, i <= stepIdx && s.trackDotOn]}>
              <Ionicons
                name={i < stepIdx ? 'checkmark' : st === 'On the way' ? 'bicycle' : 'ellipse'}
                size={12}
                color={i <= stepIdx ? '#fff' : C.muted}
              />
            </View>
            <Text style={[s.trackLabel, i <= stepIdx && { color: C.brand, fontWeight: '800' }]}>{st}</Text>
          </View>
        ))}
      </View>
      {order.status === 'On the way' && (
        <View style={s.mapBox}>
          <Ionicons name="map-outline" size={30} color={C.brand} />
          <Text style={{ color: C.ink, fontWeight: '700', marginTop: 6 }}>Rider is on the way</Text>
          <Text style={s.meta}>From {order.shopName} to {areaById(order.areaId).name}</Text>
        </View>
      )}
      {riderUser ? (
        <View style={s.riderCard}>
          <View style={s.avatar}><Text style={s.avatarText}>{riderUser.name.slice(0, 1)}</Text></View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={{ fontWeight: '800', color: C.ink }}>
              {riderUser.name} {riderUser.rider?.verified ? '✓ Verified' : ''}
            </Text>
            <Text style={s.meta}>Bike {riderUser.rider?.bike || '—'}  •  {riderUser.phone}</Text>
          </View>
          <Pressable onPress={() => Linking.openURL('tel:' + riderUser.phone)} style={s.callBtn}>
            <Ionicons name="call" size={17} color="#fff" />
          </Pressable>
        </View>
      ) : (
        <Text style={s.meta}>Rider will be assigned shortly after the shop accepts your order.</Text>
      )}
    </View>
  );
}

function CustomerOrders({ db, user, reorder }) {
  const orders = db.orders.filter((o) => o.customerPhone === user.phone).slice().reverse();
  if (orders.length === 0) {
    return <Empty icon="receipt-outline" title="No orders yet" sub="Your orders will appear here with live tracking." />;
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
      <Text style={s.cardTitle}>My orders</Text>
      {orders.map((o) => (
        <View key={o.id} style={s.card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: C.ink }}>Order #{o.number}</Text>
            <Text style={{ color: o.status === 'Delivered' ? C.green : C.brand, fontWeight: '800' }}>{o.status}</Text>
          </View>
          <Text style={s.meta}>{o.shopName}  •  {new Date(o.createdAt).toLocaleString()}  •  {rs(o.total)}  •  {PAYMENT_METHODS.find((p) => p.id === o.payment)?.name}</Text>
          <Text style={[s.meta, { marginTop: 2 }]}>{o.lines.map((l) => l.name + ' ×' + l.qty).join(', ')}</Text>
          <View style={{ marginTop: 10 }}>
            <TrackingView order={o} db={db} />
          </View>
          {o.status === 'Delivered' && (
            <Btn title="Order again" icon="repeat-outline" onPress={() => reorder(o)} style={{ marginTop: 12 }} />
          )}
        </View>
      ))}
    </ScrollView>
  );
}

// ───────────────────────────── Shop ─────────────────────────────

function ShopDashboard({ db, user, updateShop, updateOrder }) {
  const shop = db.shops.find((sh) => sh.id === user.shopId);
  if (!shop) return <Empty icon="storefront-outline" title="Shop not found" sub="Your shop profile is missing." />;
  const orders = db.orders.filter((o) => o.shopId === shop.id).slice().reverse();
  const todaySales = orders
    .filter((o) => o.status !== 'Rejected' && new Date(o.createdAt).toDateString() === new Date().toDateString())
    .reduce((s2, o) => s2 + o.subtotal, 0);
  const pending = orders.filter((o) => o.status === 'Placed').length;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
      <Text style={s.cardTitle}>{shop.name}</Text>
      <Text style={s.meta}>{shop.address}  •  {areaById(shop.areaId).name}  •  <Stars rating={shop.rating} /></Text>

      <View style={s.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', color: C.ink, fontSize: 16 }}>{shop.open ? 'Shop is OPEN' : 'Shop is CLOSED'}</Text>
            <Text style={s.meta}>Customers can {shop.open ? '' : 'not '}order right now</Text>
          </View>
          <Switch value={shop.open} onValueChange={(v) => updateShop(shop.id, { open: v })} trackColor={{ true: C.green }} />
        </View>
        <View style={{ flexDirection: 'row', marginTop: 14 }}>
          <View style={s.statBox}><Text style={s.statNum}>{rs(todaySales)}</Text><Text style={s.meta}>Today's sales</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{orders.length}</Text><Text style={s.meta}>Total orders</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{pending}</Text><Text style={s.meta}>New orders</Text></View>
        </View>
      </View>

      <Text style={s.section}>Orders</Text>
      {orders.length === 0 ? (
        <Empty icon="receipt-outline" title="No orders yet" sub="New customer orders will appear here." />
      ) : (
        orders.map((o) => (
          <View key={o.id} style={s.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', color: C.ink }}>Order #{o.number}</Text>
              <Text style={{ color: C.brand, fontWeight: '800' }}>{o.status}</Text>
            </View>
            <Text style={s.meta}>{o.customerName}  •  {o.customerPhone}</Text>
            <Text style={s.meta}>{o.address}, {areaById(o.areaId).name}</Text>
            <Text style={[s.meta, { marginTop: 4 }]}>{o.lines.map((l) => l.name + ' ×' + l.qty).join(', ')}</Text>
            <Text style={{ fontWeight: '700', color: C.ink, marginTop: 4 }}>
              {rs(o.total)}  •  {PAYMENT_METHODS.find((p) => p.id === o.payment)?.name}
            </Text>
            {o.note ? <Text style={s.meta}>Note: {o.note}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {o.status === 'Placed' && (
                <>
                  <Btn title="Accept" icon="checkmark" onPress={() => updateOrder(o.id, { status: 'Accepted' })} style={{ flex: 1 }} />
                  <Btn title="Reject" onPress={() => updateOrder(o.id, { status: 'Rejected' })} style={{ flex: 1, backgroundColor: C.red }} />
                </>
              )}
              {o.status === 'Accepted' && (
                <Btn title="Start preparing" icon="flame-outline" onPress={() => updateOrder(o.id, { status: 'Preparing' })} style={{ flex: 1 }} />
              )}
              {o.status === 'Preparing' && (
                <Text style={s.meta}>Preparing… a rider can pick it up from the Rider tab.</Text>
              )}
              {o.status === 'On the way' && <Text style={s.meta}>Rider picked up the order.</Text>}
              {o.status === 'Delivered' && <Text style={[s.meta, { color: C.green, fontWeight: '700' }]}>Delivered successfully.</Text>}
              {o.status === 'Rejected' && <Text style={[s.meta, { color: C.red }]}>Rejected.</Text>}
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

function ShopMenu({ db, user, setDb }) {
  const shop = db.shops.find((sh) => sh.id === user.shopId);
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [desc, setDesc] = useState('');
  if (!shop) return <Empty icon="storefront-outline" title="Shop not found" sub="" />;
  const items = db.menu.filter((i) => i.shopId === shop.id);

  function saveItem() {
    const p = parseInt(price, 10);
    if (!name.trim() || !p) return Alert.alert('Missing details', 'Enter item name and a valid price.');
    let menu;
    if (editId) {
      menu = db.menu.map((i) => (i.id === editId ? { ...i, name: name.trim(), price: p, desc: desc.trim() } : i));
    } else {
      menu = [...db.menu, { id: newId('item'), shopId: shop.id, name: name.trim(), price: p, desc: desc.trim(), popular: false, available: true }];
    }
    setDb({ ...db, menu });
    setShowForm(false); setEditId(null); setName(''); setPrice(''); setDesc('');
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={[s.cardTitle, { flex: 1 }]}>My menu</Text>
        <Btn title="Add item" icon="add" onPress={() => { setShowForm(true); setEditId(null); setName(''); setPrice(''); setDesc(''); }} style={{ paddingHorizontal: 14 }} />
      </View>

      {showForm && (
        <View style={s.card}>
          <Field label="Item name" placeholder="e.g. Chicken Biryani" value={name} onChangeText={setName} />
          <Field label="Price (Rs)" placeholder="350" keyboardType="number-pad" value={price} onChangeText={setPrice} />
          <Field label="Description" placeholder="Short description" value={desc} onChangeText={setDesc} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn title={editId ? 'Save changes' : 'Add to menu'} onPress={saveItem} style={{ flex: 1 }} />
            <Btn title="Cancel" onPress={() => setShowForm(false)} style={{ flex: 1, backgroundColor: C.muted }} />
          </View>
        </View>
      )}

      {items.length === 0 && !showForm ? (
        <Empty icon="restaurant-outline" title="Menu is empty" sub="Add your first item so customers can order." />
      ) : (
        items.map((item) => (
          <View key={item.id} style={s.menuRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.menuName}>{item.name}</Text>
              <Text style={s.shopTag}>{item.desc}</Text>
              <Text style={s.price}>{rs(item.price)}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Switch
                value={item.available}
                onValueChange={(v) => setDb({ ...db, menu: db.menu.map((i) => (i.id === item.id ? { ...i, available: v } : i)) })}
                trackColor={{ true: C.green }}
              />
              <View style={{ flexDirection: 'row', marginTop: 6 }}>
                <Pressable onPress={() => { setEditId(item.id); setName(item.name); setPrice(String(item.price)); setDesc(item.desc); setShowForm(true); }} style={{ marginRight: 12 }}>
                  <Ionicons name="create-outline" size={20} color={C.brand} />
                </Pressable>
                <Pressable onPress={() => Alert.alert('Delete item', 'Delete "' + item.name + '"?', [
                  { text: 'Cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => setDb({ ...db, menu: db.menu.filter((i) => i.id !== item.id) }) },
                ])}>
                  <Ionicons name="trash-outline" size={20} color={C.red} />
                </Pressable>
              </View>
            </View>
          </View>
        ))
      )}

      <Text style={s.section}>Shop settings</Text>
      <View style={s.card}>
        <Field
          label="Minimum order (Rs)"
          keyboardType="number-pad"
          value={String(shop.minOrder)}
          onChangeText={(t) => {
            const v = parseInt(t, 10);
            if (!isNaN(v)) setDb({ ...db, shops: db.shops.map((sh) => (sh.id === shop.id ? { ...sh, minOrder: v } : sh)) });
          }}
        />
        <Field
          label="Delivery radius (km)"
          keyboardType="number-pad"
          value={String(shop.radiusKm)}
          onChangeText={(t) => {
            const v = parseInt(t, 10);
            if (!isNaN(v)) setDb({ ...db, shops: db.shops.map((sh) => (sh.id === shop.id ? { ...sh, radiusKm: v } : sh)) });
          }}
        />
        <Field
          label="Base delivery fee (Rs, covers first 2 km)"
          keyboardType="number-pad"
          value={String(shop.baseFee || 100)}
          onChangeText={(t) => {
            const v = parseInt(t, 10);
            if (!isNaN(v)) setDb({ ...db, shops: db.shops.map((sh) => (sh.id === shop.id ? { ...sh, baseFee: v } : sh)) });
          }}
        />
      </View>
    </ScrollView>
  );
}

// ───────────────────────────── Rider ─────────────────────────────

function RiderHome({ db, user, setDb, updateOrder }) {
  const me = db.users[user.phone];
  const rider = me?.rider || { bike: '', online: false, verified: false, earnings: 0 };
  const available = db.orders.filter(
    (o) => ['Accepted', 'Preparing'].includes(o.status) && !o.riderPhone
  );
  const mine = db.orders.filter((o) => o.riderPhone === user.phone && o.status === 'On the way');
  const delivered = db.orders.filter((o) => o.riderPhone === user.phone && o.status === 'Delivered');
  const earnings = delivered.reduce((s2, o) => s2 + o.fee, 0);

  function setOnline(v) {
    setDb({
      ...db,
      users: { ...db.users, [user.phone]: { ...me, rider: { ...rider, online: v } } },
    });
  }

  function routeLink(o) {
    const shop = db.shops.find((sh) => sh.id === o.shopId);
    const from = shop ? areaById(shop.areaId) : AREAS[0];
    const to = areaById(o.areaId);
    Linking.openURL(
      'https://www.google.com/maps/dir/?api=1&origin=' + from.lat + ',' + from.lng +
      '&destination=' + to.lat + ',' + to.lng + '&travelmode=driving'
    );
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
      <Text style={s.cardTitle}>Rider dashboard</Text>
      <View style={s.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={s.avatar}><Text style={s.avatarText}>{user.name.slice(0, 1)}</Text></View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={{ fontWeight: '800', color: C.ink, fontSize: 16 }}>
              {user.name} {rider.verified ? '✓' : ''}
            </Text>
            <Text style={s.meta}>Bike {rider.bike}  •  {rider.verified ? 'Verified rider' : 'Verification pending'}</Text>
          </View>
          <Switch value={rider.online} onValueChange={setOnline} trackColor={{ true: C.green }} />
        </View>
        <Text style={{ marginTop: 8, color: rider.online ? C.green : C.muted, fontWeight: '700' }}>
          {rider.online ? 'You are ONLINE — new deliveries will appear below' : 'You are OFFLINE'}
        </Text>
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <View style={s.statBox}><Text style={s.statNum}>{rs(earnings)}</Text><Text style={s.meta}>Earnings</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{delivered.length}</Text><Text style={s.meta}>Deliveries done</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{available.length}</Text><Text style={s.meta}>Waiting orders</Text></View>
        </View>
      </View>

      {mine.length > 0 && <Text style={s.section}>Active delivery</Text>}
      {mine.map((o) => (
        <View key={o.id} style={[s.card, { borderColor: C.gold, borderWidth: 1.5 }]}>
          <Text style={{ fontWeight: '800', color: C.ink }}>Order #{o.number} — {o.shopName}</Text>
          <Text style={s.meta}>Pickup: {o.shopName}, {areaById(db.shops.find((sh) => sh.id === o.shopId)?.areaId || 'layyah-city').name}</Text>
          <Text style={s.meta}>Drop: {o.address}, {areaById(o.areaId).name}</Text>
          <Text style={s.meta}>Customer: {o.customerName}  •  {o.customerPhone}</Text>
          <Text style={{ fontWeight: '700', color: C.ink, marginTop: 4 }}>
            Collect {o.payment === 'cash' ? rs(o.total) + ' cash' : 'Paid via ' + o.payment}  •  Your fee {rs(o.fee)}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <Btn title="Route" icon="navigate-outline" onPress={() => routeLink(o)} style={{ flex: 1, backgroundColor: C.ink }} />
            <Btn title="Delivered" icon="checkmark-done" onPress={() => updateOrder(o.id, { status: 'Delivered' })} style={{ flex: 1, backgroundColor: C.green }} />
          </View>
        </View>
      ))}

      <Text style={s.section}>Available deliveries</Text>
      {!rider.online ? (
        <Empty icon="power-outline" title="Go online to see deliveries" sub="Turn on the switch above when you are ready to deliver." />
      ) : available.length === 0 ? (
        <Empty icon="bicycle-outline" title="No deliveries waiting" sub="Accepted orders from shops will appear here." />
      ) : (
        available.map((o) => {
          const shop = db.shops.find((sh) => sh.id === o.shopId);
          const km = shop ? distanceKm(areaById(shop.areaId), areaById(o.areaId)) : 0;
          return (
            <View key={o.id} style={s.card}>
              <Text style={{ fontWeight: '800', color: C.ink }}>Order #{o.number} — {o.shopName}</Text>
              <Text style={s.meta}>Drop: {o.address}, {areaById(o.areaId).name}  •  {km.toFixed(1)} km</Text>
              <Text style={{ fontWeight: '700', color: C.green, marginTop: 4 }}>Delivery fee {rs(o.fee)}</Text>
              <Btn
                title="Accept delivery"
                icon="bicycle-outline"
                style={{ marginTop: 10 }}
                onPress={() => updateOrder(o.id, { status: 'On the way', riderPhone: user.phone })}
              />
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

// ───────────────────────────── Profile & Support ─────────────────────────────

function ProfileScreen({ db, user, setDb, logout, cloudOk }) {
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrText, setAddrText] = useState('');
  const [supportMsg, setSupportMsg] = useState('');
  const [supportNum, setSupportNum] = useState(db.supportNumber || '');
  const saved = db.addresses[user.phone] || [];
  const demoShops = db.shops.filter((sh) => sh.demo);

  function removeDemoData() {
    Alert.alert(
      'Remove demo data?',
      'This deletes the ' + demoShops.length + ' demo shops and their menus. Real shops and orders stay.',
      [
        { text: 'Cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            const demoIds = demoShops.map((sh) => sh.id);
            setDb({
              ...db,
              shops: db.shops.filter((sh) => !sh.demo),
              menu: db.menu.filter((i) => !demoIds.includes(i.shopId)),
              demoRemoved: true,
            });
          },
        },
      ]
    );
  }

  function addAddress() {
    if (!addrText.trim()) return Alert.alert('Address required', 'Enter the address text.');
    const next = {
      ...db,
      addresses: {
        ...db.addresses,
        [user.phone]: [...saved, { id: newId('addr'), label: addrLabel, text: addrText.trim(), areaId: user.areaId }],
      },
    };
    setDb(next);
    setAddrText('');
  }

  function sendSupport() {
    if (!supportMsg.trim()) return;
    setDb({
      ...db,
      supportMessages: [
        ...db.supportMessages,
        { id: newId('sup'), phone: user.phone, name: user.name, message: supportMsg.trim(), at: Date.now() },
      ],
    });
    setSupportMsg('');
    Alert.alert('Message sent', 'Support will reply soon. Thank you.');
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
      <View style={s.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={s.avatar}><Text style={s.avatarText}>{user.name.slice(0, 1)}</Text></View>
          <View style={{ marginLeft: 12 }}>
            <Text style={{ fontWeight: '800', color: C.ink, fontSize: 17 }}>{user.name}</Text>
            <Text style={s.meta}>{user.phone}  •  {user.role === 'shop' ? 'Shop owner' : user.role === 'rider' ? 'Rider' : 'Customer'}</Text>
            <Text style={s.meta}>{areaById(user.areaId).name}</Text>
          </View>
        </View>
      </View>

      {user.role === 'customer' && (
        <>
          <Text style={s.section}>Saved addresses</Text>
          {saved.map((a) => (
            <View key={a.id} style={s.savedAddr}>
              <Ionicons name="home-outline" size={16} color={C.brand} />
              <Text style={{ marginLeft: 8, color: C.ink, flex: 1 }}>{a.label}: {a.text}</Text>
              <Pressable onPress={() => setDb({ ...db, addresses: { ...db.addresses, [user.phone]: saved.filter((x) => x.id !== a.id) } })}>
                <Ionicons name="trash-outline" size={18} color={C.red} />
              </Pressable>
            </View>
          ))}
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
            <Chip title="Home" active={addrLabel === 'Home'} onPress={() => setAddrLabel('Home')} />
            <Chip title="Office" active={addrLabel === 'Office'} onPress={() => setAddrLabel('Office')} />
            <Chip title="Other" active={addrLabel === 'Other'} onPress={() => setAddrLabel('Other')} />
          </View>
          <Field label="New address" placeholder="House / street / mohalla" value={addrText} onChangeText={setAddrText} />
          <Btn title="Save address" icon="bookmark-outline" onPress={addAddress} />
        </>
      )}

      <Text style={s.section}>Help & support</Text>
      <View style={s.card}>
        {db.supportNumber ? (
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
            <Btn title="Call support" icon="call-outline" onPress={() => Linking.openURL('tel:' + db.supportNumber)} style={{ flex: 1 }} />
            <Btn title="WhatsApp" icon="logo-whatsapp" onPress={() => Linking.openURL('https://wa.me/' + db.supportNumber.replace(/[^0-9]/g, ''))} style={{ flex: 1, backgroundColor: C.green }} />
          </View>
        ) : (
          <Text style={[s.meta, { marginBottom: 10 }]}>Send us a message below and we will get back to you.</Text>
        )}
        <Field label="Your message" placeholder="Describe your issue" value={supportMsg} onChangeText={setSupportMsg} multiline />
        <Btn title="Send message" icon="send-outline" onPress={sendSupport} />
      </View>

      <Text style={s.section}>Owner tools</Text>
      <View style={s.card}>
        <Text style={[s.meta, { marginBottom: 10 }]}>
          Cloud sync: {cloudOk ? 'Connected (Firebase)' : 'Off — working on this phone only'}
        </Text>
        <Field label="Support phone / WhatsApp number" placeholder="0300 1234567" keyboardType="phone-pad" value={supportNum} onChangeText={setSupportNum} />
        <Btn
          title="Save support number"
          icon="call-outline"
          onPress={() => {
            setDb({ ...db, supportNumber: normalizePhone(supportNum) });
            Alert.alert('Saved', 'Customers will now see Call / WhatsApp support buttons.');
          }}
        />
        {demoShops.length > 0 ? (
          <Btn title={'Remove demo shops (' + demoShops.length + ')'} icon="trash-outline" onPress={removeDemoData} style={{ marginTop: 10, backgroundColor: C.red }} />
        ) : null}
      </View>

      <Text style={s.section}>Support inbox</Text>
      {db.supportMessages.length === 0 ? (
        <Empty icon="mail-open-outline" title="No messages" sub="Customer support messages will appear here." />
      ) : (
        db.supportMessages.slice().reverse().map((m) => (
          <View key={m.id} style={s.card}>
            <Text style={{ fontWeight: '800', color: C.ink }}>{m.name}  •  {m.phone}</Text>
            <Text style={[s.meta, { marginTop: 2 }]}>{new Date(m.at).toLocaleString()}</Text>
            <Text style={{ color: C.ink, marginTop: 6 }}>{m.message}</Text>
            <Pressable onPress={() => Linking.openURL('https://wa.me/' + String(m.phone).replace(/[^0-9]/g, ''))} style={{ marginTop: 8 }}>
              <Text style={{ color: C.green, fontWeight: '800' }}>Reply on WhatsApp</Text>
            </Pressable>
          </View>
        ))
      )}

      <Btn title="Logout" icon="log-out-outline" onPress={logout} style={{ marginTop: 20, backgroundColor: C.ink }} />
      <Text style={[s.meta, { textAlign: 'center', marginTop: 14 }]}>
        Layyah Food Delivery v1.0  •  {PHONE_AUTH_ENABLED ? 'Real SMS OTP via Firebase' : 'Demo OTP mode — real SMS starts after Firebase Phone sign-in is enabled'}
      </Text>
    </ScrollView>
  );
}

// ───────────────────────────── App root ─────────────────────────────

export default function App() {
  const [db, setDbState] = useState(null);
  const [sessionPhone, setSessionPhone] = useState(null);
  const [tab, setTab] = useState('home');
  const [openShopId, setOpenShopId] = useState(null);
  const [cart, setCart] = useState({});
  const [cartShopId, setCartShopId] = useState(null);
  const [checkout, setCheckout] = useState(false);
  const [custArea, setCustArea] = useState('layyah-city');
  const [cloudOk, setCloudOk] = useState(true);
  const dbRef = useRef(null);
  const recaptchaRef = useRef(null);
  const cloudSeededRef = useRef(false);

  useEffect(() => {
    (async () => {
      const loaded = await loadDb();
      dbRef.current = loaded;
      setDbState(loaded);
      const sess = await AsyncStorage.getItem('layyah-session');
      if (sess && loaded.users[sess]) {
        setSessionPhone(sess);
        setCustArea(loaded.users[sess].areaId || 'layyah-city');
      }
      // Cloud sync: Firestore snapshots update shared data; local-only
      // fields (favourites, addresses) are preserved.
      const unsub = subscribeCloud(
        (partial) => {
          setCloudOk(true);
          const cur = dbRef.current;
          if (!cur) return;
          const next = { ...cur, ...partial };
          if (partial.users) next.users = { ...cur.users, ...partial.users };
          // First cloud contact with an empty cloud: seed demo shops up so
          // every phone sees the same starting point.
          if (
            !cloudSeededRef.current &&
            partial.shops &&
            partial.shops.length === 0 &&
            cur.shops.length > 0 &&
            !cur.demoRemoved
          ) {
            cloudSeededRef.current = true;
            pushAll(cur);
            return;
          }
          if (partial.shops && partial.shops.length > 0) cloudSeededRef.current = true;
          dbRef.current = next;
          setDbState(next);
          saveDb(next);
        },
        () => setCloudOk(false)
      );
      return unsub;
    })();
  }, []);

  function setDb(next) {
    const prev = dbRef.current;
    dbRef.current = next;
    setDbState(next);
    saveDb(next);
    if (prev) syncDiff(prev, next);
  }

  const user = sessionPhone && db ? db.users[sessionPhone] : null;

  async function onLogin(u) {
    setSessionPhone(u.phone);
    setCustArea(u.areaId || 'layyah-city');
    setTab('home');
    await AsyncStorage.setItem('layyah-session', u.phone);
  }

  async function logout() {
    setSessionPhone(null);
    setOpenShopId(null);
    setCheckout(false);
    setCart({});
    await AsyncStorage.removeItem('layyah-session');
  }

  function toggleFav(shopId) {
    const favs = db.favourites[user.phone] || [];
    const nextFavs = favs.includes(shopId) ? favs.filter((f) => f !== shopId) : [...favs, shopId];
    setDb({ ...db, favourites: { ...db.favourites, [user.phone]: nextFavs } });
  }

  function openShop(shop) {
    if (cartShopId && cartShopId !== shop.id && Object.keys(cart).length > 0) {
      Alert.alert('Start new cart?', 'Your cart has items from another shop. Clear it and open this shop?', [
        { text: 'Cancel' },
        { text: 'Clear & open', onPress: () => { setCart({}); setCartShopId(shop.id); setOpenShopId(shop.id); } },
      ]);
      return;
    }
    setCartShopId(shop.id);
    setOpenShopId(shop.id);
  }

  function placeOrder(payload) {
    const shop = db.shops.find((sh) => sh.id === payload.shopId);
    const order = {
      id: newId('order'),
      number: db.orders.length + 1,
      customerPhone: user.phone,
      customerName: user.name,
      shopId: payload.shopId,
      shopName: shop ? shop.name : 'Shop',
      lines: payload.lines,
      subtotal: payload.subtotal,
      fee: payload.fee,
      total: payload.total,
      payment: payload.payment,
      address: payload.address,
      areaId: payload.areaId,
      note: payload.note,
      status: 'Placed',
      riderPhone: null,
      createdAt: Date.now(),
    };
    setDb({ ...db, orders: [...db.orders, order] });
    setCheckout(false);
    setOpenShopId(null);
    setTab('orders');
    Alert.alert('Order placed', 'Order #' + order.number + ' sent to ' + order.shopName + '. Track it in My Orders.');
  }

  function updateOrder(id, patch) {
    setDb({ ...db, orders: db.orders.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
  }

  function updateShop(id, patch) {
    setDb({ ...db, shops: db.shops.map((sh) => (sh.id === id ? { ...sh, ...patch } : sh)) });
  }

  function reorder(order) {
    const nextCart = {};
    order.lines.forEach((l) => { nextCart[l.itemId] = l.qty; });
    setCart(nextCart);
    setCartShopId(order.shopId);
    setOpenShopId(order.shopId);
    setTab('home');
  }

  if (!db) {
    return (
      <View style={[s.root, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator size="large" color={C.brand} />
        <Text style={{ marginTop: 12, color: C.muted }}>Loading Layyah Food Delivery…</Text>
      </View>
    );
  }

  if (!user) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={s.root}>
          <StatusBar style="dark" />
          {PHONE_AUTH_ENABLED ? (
            <FirebaseRecaptchaVerifierModal
              ref={(r) => {
                recaptchaRef.current = r;
                global.__recaptchaVerifier = r;
              }}
              firebaseConfig={FIREBASE_CONFIG}
              attemptInvisibleVerification
            />
          ) : null}
          <AuthScreen db={db} setDb={setDb} onLogin={onLogin} />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  const tabs =
    user.role === 'shop'
      ? [
          { id: 'home', label: 'Dashboard', icon: 'grid-outline' },
          { id: 'menu', label: 'Menu', icon: 'restaurant-outline' },
          { id: 'profile', label: 'Profile', icon: 'person-outline' },
        ]
      : user.role === 'rider'
      ? [
          { id: 'home', label: 'Deliveries', icon: 'bicycle-outline' },
          { id: 'profile', label: 'Profile', icon: 'person-outline' },
        ]
      : [
          { id: 'home', label: 'Home', icon: 'home-outline' },
          { id: 'orders', label: 'My Orders', icon: 'receipt-outline' },
          { id: 'profile', label: 'Profile', icon: 'person-outline' },
        ];

  const activeShop = openShopId ? db.shops.find((sh) => sh.id === openShopId) : null;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.root}>
        <StatusBar style="dark" />
        <Header
          title="Layyah Food Delivery"
          subtitle={
            user.role === 'shop' ? 'Shop dashboard' : user.role === 'rider' ? 'Rider dashboard' : 'Delivering in ' + areaById(custArea).name
          }
        />
        <View style={{ flex: 1 }}>
          {user.role === 'customer' && checkout && activeShop ? (
            <Checkout
              db={db} user={user} shop={activeShop} custArea={custArea}
              cart={cart} setCart={setCart} placeOrder={placeOrder}
              goBack={() => setCheckout(false)}
            />
          ) : user.role === 'customer' && activeShop ? (
            <ShopDetail
              db={db} shop={activeShop} custArea={custArea} cart={cart} setCart={setCart}
              goBack={() => setOpenShopId(null)} goCart={() => setCheckout(true)}
            />
          ) : tab === 'profile' ? (
            <ProfileScreen db={db} user={user} setDb={setDb} logout={logout} cloudOk={cloudOk} />
          ) : user.role === 'shop' && tab === 'menu' ? (
            <ShopMenu db={db} user={user} setDb={setDb} />
          ) : user.role === 'shop' ? (
            <ShopDashboard db={db} user={user} updateShop={updateShop} updateOrder={updateOrder} />
          ) : user.role === 'rider' ? (
            <RiderHome db={db} user={user} setDb={setDb} updateOrder={updateOrder} />
          ) : tab === 'orders' ? (
            <CustomerOrders db={db} user={user} reorder={reorder} />
          ) : (
            <CustomerHome
              db={db} user={user} custArea={custArea} setCustArea={setCustArea}
              openShop={openShop} toggleFav={toggleFav} cloudOk={cloudOk}
            />
          )}
        </View>
        <View style={s.tabBar}>
          {tabs.map((t) => (
            <Pressable
              key={t.id}
              onPress={() => { setTab(t.id); setCheckout(false); if (t.id !== 'home') setOpenShopId(null); }}
              style={s.tabItem}
            >
              <Ionicons name={t.icon} size={22} color={tab === t.id ? C.brand : C.muted} />
              <Text style={[s.tabLabel, tab === t.id && { color: C.brand, fontWeight: '800' }]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.cream },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: C.line,
  },
  headerTitle: { color: C.brand, fontSize: 19, fontWeight: '900' },
  headerSub: { color: C.muted, fontSize: 12, marginTop: 2 },
  authWrap: { padding: 20, paddingBottom: 40, alignItems: 'stretch' },
  logoBadge: {
    alignSelf: 'center', width: 84, height: 84, borderRadius: 42, backgroundColor: C.brand,
    alignItems: 'center', justifyContent: 'center', marginTop: 18,
    borderWidth: 3, borderColor: C.gold,
  },
  appName: { textAlign: 'center', fontSize: 26, fontWeight: '900', color: C.brand, marginTop: 14 },
  appTag: { textAlign: 'center', color: C.muted, marginTop: 4, marginBottom: 20 },
  card: {
    backgroundColor: C.card, borderRadius: 18, padding: 16, marginBottom: 14,
    borderWidth: 1, borderColor: C.line,
    shadowColor: '#7A1020', shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  cardTitle: { fontSize: 19, fontWeight: '900', color: C.ink, marginBottom: 4 },
  cardSub: { color: C.muted, marginBottom: 14, fontSize: 13 },
  label: { fontSize: 13, fontWeight: '700', color: C.ink, marginBottom: 6 },
  input: {
    backgroundColor: '#FFFDFB', borderWidth: 1, borderColor: C.line, borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 11, color: C.ink, fontSize: 15,
  },
  btn: {
    backgroundColor: C.brand, borderRadius: 14, paddingVertical: 13, paddingHorizontal: 16,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },
  btnDisabled: { backgroundColor: '#C9A7AD' },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  chip: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: C.chip, borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 8, marginRight: 8, borderWidth: 1, borderColor: C.line,
  },
  chipActive: { backgroundColor: C.brand, borderColor: C.brand },
  chipText: { color: C.brand, fontWeight: '700', fontSize: 13 },
  modeNote: { textAlign: 'center', color: C.muted, fontSize: 12, marginTop: 12 },
  demoBox: {
    backgroundColor: '#FFF3D6', borderWidth: 1, borderColor: C.gold, borderRadius: 12,
    padding: 12, alignItems: 'center', marginBottom: 14,
  },
  demoLabel: { color: '#8A6D1F', fontSize: 12, fontWeight: '700' },
  demoCode: { color: C.ink, fontSize: 28, fontWeight: '900', letterSpacing: 4, marginTop: 2 },
  footNote: { textAlign: 'center', color: C.muted, fontSize: 12, marginTop: 6 },
  hero: {
    backgroundColor: '#FFFFFF', borderRadius: 20, overflow: 'hidden',
    borderWidth: 1, borderColor: C.line,
  },
  heroImg: { width: '100%', height: 150 },
  heroOverlay: { padding: 16, backgroundColor: '#FFFFFF' },
  heroTitle: { color: C.ink, fontSize: 20, fontWeight: '900' },
  heroSub: { color: C.muted, fontSize: 13, marginTop: 3 },
  gpsBtn: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: C.chip,
    borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, marginLeft: 10,
    borderWidth: 1, borderColor: C.line,
  },
  catCard: {
    width: 92, marginRight: 10, backgroundColor: '#fff', borderRadius: 16,
    borderWidth: 1, borderColor: C.line, overflow: 'hidden', alignItems: 'center',
  },
  catCardActive: { borderColor: C.brand, borderWidth: 2 },
  catImg: { width: '100%', height: 58 },
  catLabel: { fontSize: 12, fontWeight: '800', color: C.ink, paddingVertical: 7 },
  demoBadge: {
    backgroundColor: '#FFF3D6', borderWidth: 1, borderColor: C.gold, borderRadius: 6,
    paddingHorizontal: 5, paddingVertical: 1, marginLeft: 6,
  },
  demoBadgeText: { fontSize: 9, fontWeight: '900', color: '#8A6D1F' },
  demoBanner: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFF8E6',
    borderWidth: 1, borderColor: C.gold, borderRadius: 14, padding: 10, marginTop: 12,
  },
  demoBannerText: { flex: 1, marginLeft: 8, color: '#7A5C14', fontSize: 12 },
  warnBanner: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFF3D6',
    borderWidth: 1, borderColor: C.gold, borderRadius: 14, padding: 10, marginTop: 12,
  },
  warnText: { flex: 1, marginLeft: 8, color: '#7A5C14', fontSize: 12 },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 14,
    borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 10,
  },
  section: { fontSize: 16, fontWeight: '900', color: C.ink, marginTop: 14, marginBottom: 10 },
  shopCard: {
    flexDirection: 'row', backgroundColor: '#fff', borderRadius: 16, padding: 12, marginBottom: 10,
    borderWidth: 1, borderColor: C.line, alignItems: 'center',
  },
  shopThumb: {
    width: 72, height: 72, borderRadius: 14, backgroundColor: C.chip, marginRight: 12,
  },
  menuThumb: {
    width: 62, height: 62, borderRadius: 12, backgroundColor: C.chip, marginRight: 12,
  },
  shopName: { fontSize: 15, fontWeight: '800', color: C.ink, flexShrink: 1 },
  shopTag: { color: C.muted, fontSize: 12, marginTop: 2 },
  meta: { color: C.muted, fontSize: 12 },
  menuRow: {
    flexDirection: 'row', backgroundColor: '#fff', borderRadius: 16, padding: 12, marginBottom: 10,
    borderWidth: 1, borderColor: C.line, alignItems: 'center',
  },
  menuName: { fontSize: 15, fontWeight: '800', color: C.ink },
  price: { color: C.brand, fontWeight: '800', marginTop: 4 },
  qtyBox: { flexDirection: 'row', alignItems: 'center' },
  qtyBtn: {
    width: 32, height: 32, borderRadius: 10, backgroundColor: C.brand,
    alignItems: 'center', justifyContent: 'center',
  },
  qtyBtnText: { color: '#fff', fontSize: 18, fontWeight: '900' },
  qtyNum: { width: 30, textAlign: 'center', fontWeight: '800', color: C.ink, fontSize: 15 },
  bottomBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.line, padding: 14,
  },
  lineRow: { flexDirection: 'row', paddingVertical: 5 },
  savedAddr: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: C.chip, borderRadius: 12,
    padding: 10, marginBottom: 8, borderWidth: 1, borderColor: C.line,
  },
  payRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 14,
    padding: 13, marginBottom: 8, borderWidth: 1, borderColor: C.line,
  },
  payRowActive: { borderColor: C.brand, backgroundColor: C.chip },
  trackBar: { flexDirection: 'row', marginVertical: 10 },
  trackDot: {
    width: 24, height: 24, borderRadius: 12, backgroundColor: C.line,
    alignItems: 'center', justifyContent: 'center',
  },
  trackDotOn: { backgroundColor: C.brand },
  trackLabel: { fontSize: 9, color: C.muted, marginTop: 4, textAlign: 'center' },
  mapBox: {
    backgroundColor: '#FDF1E7', borderRadius: 14, borderWidth: 1, borderColor: C.line,
    padding: 14, alignItems: 'center', marginVertical: 8,
  },
  riderCard: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: C.chip, borderRadius: 14,
    padding: 10, marginTop: 8, borderWidth: 1, borderColor: C.line,
  },
  avatar: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: C.brand,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontWeight: '900', fontSize: 18 },
  callBtn: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: C.green,
    alignItems: 'center', justifyContent: 'center',
  },
  statBox: { flex: 1, alignItems: 'center' },
  statNum: { fontSize: 17, fontWeight: '900', color: C.brand },
  empty: { alignItems: 'center', paddingVertical: 36, paddingHorizontal: 20 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: C.ink, marginTop: 10 },
  emptySub: { color: C.muted, textAlign: 'center', marginTop: 4, fontSize: 13 },
  tabBar: {
    flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.line,
    paddingTop: 8, paddingBottom: 10,
  },
  tabItem: { flex: 1, alignItems: 'center' },
  tabLabel: { fontSize: 11, color: C.muted, marginTop: 3 },
});
