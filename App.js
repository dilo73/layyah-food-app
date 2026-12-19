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
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
// Real SMS OTP uses @react-native-firebase/auth (see lib/auth.js); no
// reCAPTCHA modal is needed. Demo OTP mode never touches the native module.
import {
  PHONE_AUTH_ENABLED,
  getFirebaseSession,
  isValidPkMobile,
  normalizePhone,
  sendOtp,
  verifyOtp,
} from './lib/auth';
import {
  APP_VERSION,
  AREAS,
  CANCEL_REASONS,
  CATEGORIES,
  COMPLAINT_CATEGORIES,
  DEFAULT_UPDATE_URL,
  ORDER_STEPS,
  PAYMENT_ACCOUNT,
  PAYMENT_METHODS,
  PHOTOS,
  REJECT_REASONS,
  SUPPORT_NUMBER,
  SUPPORT_WHATSAPP,
  areaById,
  deliveredAt,
  discountedPrice,
  distanceKm,
  etaForShop,
  feeBreakdown,
  isNewerVersion,
  isPeakNow,
  isShopOpenNow,
  itemPhoto,
  minsToTime,
  newId,
  rs,
  shopClosedText,
  shopCoords,
  shopDefaults,
  shopPhoto,
  shopRatingInfo,
  timeToMins,
} from './lib/data';
import { COLLECTIONS, removeDoc, subscribeCloud, syncDiff } from './lib/cloud';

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
    shops: [], // production starts empty — real shops register in the app
    menu: [],
    orders: [],
    ratings: [], // {id, orderId, shopId, customerPhone, customerName, stars, text, at}
    complaints: [], // {id, orderId, shopId, customerPhone, customerName, category, text, status, at}
    appMeta: null, // lfd_meta/app: {latestVersion, updateUrl, message}
    favourites: {}, // phone -> [shopId]
    addresses: {}, // phone -> [{id,label,text,areaId}]
    supportNumber: SUPPORT_NUMBER,
    supportMessages: [],
    demoRemoved: true,
  };
}

// Production cleanup: strip demo shops/menu left over from test builds and
// make sure the support number + ratings defaults exist on old installs.
function normalizeDb(db) {
  const demoIds = (db.shops || []).filter((sh) => sh.demo).map((sh) => sh.id);
  const next = {
    ...db,
    shops: (db.shops || []).filter((sh) => !sh.demo),
    menu: (db.menu || []).filter((i) => !demoIds.includes(i.shopId)),
    ratings: db.ratings || [],
    complaints: db.complaints || [],
    appMeta: db.appMeta || null,
    supportNumber: db.supportNumber || SUPPORT_NUMBER,
    demoRemoved: true,
  };
  return next;
}

async function loadDb() {
  try {
    const raw = await AsyncStorage.getItem(DB_KEY);
    if (raw) return normalizeDb({ ...freshDb(), ...JSON.parse(raw) });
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

/** Read-only 5-star row for a rating value. */
function StarRow({ stars, size }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Ionicons
          key={n}
          name={n <= stars ? 'star' : 'star-outline'}
          size={size || 16}
          color={C.gold}
          style={{ marginRight: 2 }}
        />
      ))}
    </View>
  );
}

/** Tappable 1–5 star picker. */
function StarPicker({ value, onChange }) {
  return (
    <View style={{ flexDirection: 'row', marginVertical: 8 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} onPress={() => onChange(n)} hitSlop={6} style={{ marginRight: 6 }}>
          <Ionicons name={n <= value ? 'star' : 'star-outline'} size={32} color={C.gold} />
        </Pressable>
      ))}
    </View>
  );
}

function timeAgo(ts) {
  if (!ts) return '';
  const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (sec < 60) return sec + 's ago';
  const min = Math.round(sec / 60);
  if (min < 60) return min + ' min ago';
  return Math.round(min / 60) + ' hr ago';
}

// Pick a photo, shrink it, and return a base64 data URI (max ~180 KB).
// Returns null when cancelled; alerts and returns null when too large.
async function pickPhotoBase64() {
  try {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== 'granted') {
      Alert.alert('Photos off', 'Photo permission was not granted.');
      return null;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.7,
    });
    if (res.canceled || !res.assets || !res.assets[0]) return null;
    const asset = res.assets[0];
    const actions = asset.width > 800 ? [{ resize: { width: 800 } }] : [];
    const out = await manipulateAsync(asset.uri, actions, {
      compress: 0.6,
      format: SaveFormat.JPEG,
      base64: true,
    });
    const bytes = Math.round(((out.base64 || '').length * 3) / 4);
    if (bytes > 180 * 1024) {
      Alert.alert('Photo too large', 'This photo is still too large after compression. Please pick a smaller photo.');
      return null;
    }
    return 'data:image/jpeg;base64,' + out.base64;
  } catch (e) {
    Alert.alert('Photo unavailable', 'Could not read that photo. Please try another one.');
    return null;
  }
}

function photoUri(photo) {
  return photo ? { uri: photo } : null;
}

// Local notifications (work without FCM). Real remote push is added later
// once Firebase Cloud Messaging is configured; nothing here may crash in
// demo mode or without google-services.json.
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
} catch (e) {}

async function notifyLocal(title, body) {
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body },
      trigger: null,
    });
  } catch (e) {}
}

async function registerPushToken() {
  try {
    const perm = await Notifications.requestPermissionsAsync();
    if (perm.status !== 'granted') return null;
    const projectId =
      (Constants.expoConfig && Constants.expoConfig.extra && Constants.expoConfig.extra.eas &&
        Constants.expoConfig.extra.eas.projectId) || undefined;
    const token = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    return token && token.data ? token.data : null;
  } catch (e) {
    return null;
  }
}

function fmtDateTime(ts) {
  return ts ? new Date(ts).toLocaleString() : '';
}

function fmtTime(ts) {
  return ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}

/** Start-of-period timestamps for Today / Week (Mon) / Month stats. */
function periodStarts() {
  const now = new Date();
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const week = new Date(day);
  week.setDate(week.getDate() - ((week.getDay() + 6) % 7));
  const month = new Date(now.getFullYear(), now.getMonth(), 1);
  return { day: day.getTime(), week: week.getTime(), month: month.getTime() };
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
  const [cnic, setCnic] = useState('');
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
    const res = await verifyOtp(fullPhone, code.trim());
    setBusy(false);
    if (!res) {
      Alert.alert('Wrong code', 'The OTP code is incorrect. Please check and try again.');
      return;
    }
    const existing = db.users[fullPhone];
    if (existing) {
      // Real OTP: remember the Firebase uid on the user record.
      const fb = getFirebaseSession();
      if (fb && fb.uid && existing.firebaseUid !== fb.uid) {
        const updated = { ...existing, firebaseUid: fb.uid };
        setDb({ ...db, users: { ...db.users, [fullPhone]: updated } });
        onLogin(updated);
      } else {
        onLogin(existing);
      }
    } else {
      setStep('profile');
    }
  }

  function completeProfile() {
    if (!name.trim()) return Alert.alert('Name required', 'Please enter your name.');
    const user = { phone: fullPhone, name: name.trim(), role, areaId: area };
    const fb = getFirebaseSession();
    if (fb && fb.uid) user.firebaseUid = fb.uid;
    const next = { ...db, users: { ...db.users } };
    if (role === 'shop') {
      if (!shopName.trim()) return Alert.alert('Shop name required', 'Please enter your shop name.');
      const shop = {
        id: newId('shop'), ownerPhone: fullPhone, name: shopName.trim(),
        category: shopCat, areaId: shopArea,
        address: shopAddress.trim() || areaById(shopArea).name,
        rating: 5.0, open: true, active: true, minOrder: 200, baseFee: 100, radiusKm: 8, verified: false,
        tagline: 'New shop on Layyah Food Delivery',
        ...shopDefaults(),
      };
      next.shops = [...db.shops, shop];
      user.shopId = shop.id;
    }
    if (role === 'rider') {
      if (!bike.trim()) return Alert.alert('Bike number required', 'Please enter your bike number.');
      user.rider = {
        bike: bike.trim().toUpperCase(), online: false, verified: false, blocked: false, earnings: 0,
        cnicNumber: cnic.trim(), cnicPhoto: '', bikePhoto: '',
      };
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
                <>
                  <Field label="Bike number" placeholder="e.g. LYK 1234" value={bike} onChangeText={setBike} autoCapitalize="characters" />
                  <Field label="CNIC number (optional now, needed for verification)" placeholder="e.g. 32103-1234567-1" value={cnic} onChangeText={setCnic} keyboardType="number-pad" />
                  <Text style={[s.meta, { marginBottom: 12 }]}>You can upload CNIC and bike photos after login, from your rider dashboard.</Text>
                </>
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

function ShopCard({ shop, km, isFav, ratingInfo, onPress, onFav }) {
  const fee = feeBreakdown(shop, km).total;
  const eta = etaForShop(shop, km);
  const tooFar = km > (shop.radiusKm || 8);
  const openNow = isShopOpenNow(shop);
  const info = ratingInfo || { avg: shop.rating || 0, count: 0 };
  return (
    <Pressable onPress={onPress} style={[s.shopCard, (!openNow || tooFar) && { opacity: 0.65 }]}>
      <Image source={{ uri: shopPhoto(shop) }} style={s.shopThumb} resizeMode="cover" />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={s.shopName} numberOfLines={1}>{shop.name}</Text>
          {shop.verified ? <Ionicons name="shield-checkmark" size={15} color={C.green} style={{ marginLeft: 5 }} /> : null}
        </View>
        <Text style={s.shopTag} numberOfLines={1}>{shop.tagline}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
          {info.count > 0 ? (
            <>
              <Stars rating={info.avg} />
              <Text style={s.meta}> ({info.count})</Text>
            </>
          ) : (
            <Text style={[s.meta, { fontWeight: '700', color: C.brand }]}>New shop</Text>
          )}
          <Text style={s.meta}>  •  {km.toFixed(1)} km  •  {eta} min  •  Fee {rs(fee)}</Text>
        </View>
        <Text style={[s.meta, { marginTop: 2 }]}>
          {openNow ? (tooFar ? 'Outside delivery radius' : 'Open now') : shopClosedText(shop)}  •  Min order {rs(shop.minOrder)}
        </Text>
        {shop.busyMode ? (
          <Text style={{ color: '#8A6D1F', fontSize: 12, fontWeight: '800', marginTop: 2 }}>Busy — orders may take a little longer</Text>
        ) : null}
        {shop.offerText ? (
          <Text style={{ color: C.green, fontSize: 12, fontWeight: '800', marginTop: 2 }}>{shop.offerText}</Text>
        ) : null}
        {isPeakNow(shop) ? (
          <Text style={{ color: C.brand, fontSize: 12, fontWeight: '700', marginTop: 2 }}>Peak time — delivery fee is higher right now</Text>
        ) : null}
      </View>
      <Pressable onPress={onFav} hitSlop={10} style={{ padding: 4 }}>
        <Ionicons name={isFav ? 'heart' : 'heart-outline'} size={22} color={isFav ? C.brand : C.muted} />
      </Pressable>
    </Pressable>
  );
}

const PRICE_FILTERS = [
  { id: 'all', label: 'All prices', test: () => true },
  { id: 'u300', label: 'Under Rs 300', test: (p) => p < 300 },
  { id: '300-600', label: 'Rs 300–600', test: (p) => p >= 300 && p <= 600 },
  { id: 'a600', label: 'Above Rs 600', test: (p) => p > 600 },
];

function CustomerHome({ db, user, custArea, setCustArea, custCoords, setCustCoords, openShop, toggleFav, cloudOk, onRegisterShop }) {
  const [cat, setCat] = useState('all');
  const [query, setQuery] = useState('');
  const [gpsBusy, setGpsBusy] = useState(false);
  const [sortBy, setSortBy] = useState('nearest'); // nearest | rated | fastest
  const [priceFilter, setPriceFilter] = useState('all');
  const favs = db.favourites[user.phone] || [];
  const myArea = areaById(custArea);
  const myPos = custCoords || myArea;
  const priceTest = (PRICE_FILTERS.find((f) => f.id === priceFilter) || PRICE_FILTERS[0]).test;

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
      const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setCustCoords(coords);
      let best = AREAS[0];
      let bestKm = Infinity;
      AREAS.forEach((a) => {
        const km = distanceKm(coords, a);
        if (km < bestKm) { bestKm = km; best = a; }
      });
      setCustArea(best.id);
      Alert.alert('Location set', 'Nearest shops first, from your GPS location (' + best.name + ').');
    } catch (e) {
      Alert.alert('Location unavailable', 'Could not read GPS. Please pick your area manually.');
    }
    setGpsBusy(false);
  }

  const q = query.trim().toLowerCase();
  const shops = db.shops
    .filter((sh) => sh.active !== false) // admin-removed shops never show to customers
    .filter((sh) => cat === 'all' || sh.category === cat)
    .filter((sh) => !q || sh.name.toLowerCase().includes(q) || (sh.tagline || '').toLowerCase().includes(q))
    .map((sh) => {
      const km = distanceKm(myPos, shopCoords(sh));
      return { shop: sh, km, eta: etaForShop(sh, km), info: shopRatingInfo(db.ratings, sh) };
    })
    .sort((a, b) => {
      if (sortBy === 'rated') return b.info.avg - a.info.avg || a.km - b.km;
      if (sortBy === 'fastest') return a.eta - b.eta || a.km - b.km;
      return a.km - b.km; // nearest first (default)
    });

  // Menu items matching the search text + price filter (tap → open its shop).
  const matchingItems = q
    ? db.menu
        .filter((i) => !i.deleted && i.available !== false)
        .filter((i) => i.name.toLowerCase().includes(q) || (i.desc || '').toLowerCase().includes(q))
        .filter((i) => priceTest(discountedPrice(i)))
        .map((i) => ({ item: i, shop: db.shops.find((sh) => sh.id === i.shopId && sh.active !== false) }))
        .filter((x) => x.shop)
        .slice(0, 12)
    : [];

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
          <Text style={s.warnText}>Offline — showing saved menu. Orders will sync when the connection returns.</Text>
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
          placeholder="Search shops or dishes (e.g. biryani)"
          placeholderTextColor="#B79BA0"
          style={{ flex: 1, marginLeft: 8, color: C.ink }}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
        <Chip title="Nearest" icon="location-outline" active={sortBy === 'nearest'} onPress={() => setSortBy('nearest')} />
        <Chip title="Top rated" icon="star-outline" active={sortBy === 'rated'} onPress={() => setSortBy('rated')} />
        <Chip title="Fastest" icon="flash-outline" active={sortBy === 'fastest'} onPress={() => setSortBy('fastest')} />
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
        {PRICE_FILTERS.map((f) => (
          <Chip key={f.id} title={f.label} active={priceFilter === f.id} onPress={() => setPriceFilter(f.id)} />
        ))}
      </ScrollView>

      {matchingItems.length > 0 ? (
        <>
          <Text style={s.section}>Dishes matching “{query.trim()}”</Text>
          {matchingItems.map(({ item, shop }) => (
            <Pressable key={item.id} onPress={() => openShop(shop)} style={s.menuRow}>
              <Image source={{ uri: itemPhoto(item) }} style={s.menuThumb} resizeMode="cover" />
              <View style={{ flex: 1 }}>
                <Text style={s.menuName}>{item.name}</Text>
                <Text style={s.shopTag}>{shop.name}  •  {distanceKm(myPos, shopCoords(shop)).toFixed(1)} km  •  {etaForShop(shop, distanceKm(myPos, shopCoords(shop)))} min</Text>
                <Text style={s.price}>{rs(discountedPrice(item))}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={C.muted} />
            </Pressable>
          ))}
        </>
      ) : null}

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
        db.shops.filter((sh) => sh.active !== false).length === 0 ? (
          <View style={s.empty}>
            <Ionicons name="storefront-outline" size={44} color={C.gold} />
            <Text style={s.emptyTitle}>No shops yet in your area</Text>
            <Text style={s.emptySub}>
              Layyah's shops are joining one by one. Own a restaurant, grocery,
              pharmacy or sweets shop? Register it here and start receiving orders.
            </Text>
            <Btn
              title="Register your shop"
              icon="storefront-outline"
              onPress={onRegisterShop}
              style={{ marginTop: 16, alignSelf: 'stretch' }}
            />
          </View>
        ) : (
          <Empty icon="storefront-outline" title="No shops found" sub="Try another category or area." />
        )
      ) : (
        shops.map(({ shop, km, info }) => (
          <ShopCard
            key={shop.id}
            shop={shop}
            km={km}
            isFav={favs.includes(shop.id)}
            ratingInfo={info}
            onPress={() => openShop(shop)}
            onFav={() => toggleFav(shop.id)}
          />
        ))
      )}
    </ScrollView>
  );
}

function ShopDetail({ db, shop, custArea, custCoords, cart, setCart, goBack, goCart }) {
  const [priceFilter, setPriceFilter] = useState('all');
  const priceTest = (PRICE_FILTERS.find((f) => f.id === priceFilter) || PRICE_FILTERS[0]).test;
  const km = distanceKm(custCoords || areaById(custArea), shopCoords(shop));
  const fee = feeBreakdown(shop, km).total;
  const openNow = isShopOpenNow(shop);
  const allItems = db.menu.filter((i) => i.shopId === shop.id && !i.deleted);
  const items = allItems.filter((i) => priceTest(discountedPrice(i)));
  const info = shopRatingInfo(db.ratings, shop);
  const reviews = (db.ratings || [])
    .filter((r) => r.shopId === shop.id)
    .slice()
    .reverse()
    .slice(0, 10);
  const count = Object.values(cart).reduce((a, b) => a + b, 0);
  const subtotal = allItems.reduce((sum, i) => sum + (cart[i.id] || 0) * discountedPrice(i), 0);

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
              {shop.address}  •  {km.toFixed(1)} km  •  {etaForShop(shop, km)} min  •  Delivery {rs(fee)}
            </Text>
            <Text style={s.heroSub}>
              Minimum order {rs(shop.minOrder)}  •  {openNow ? 'Open now' : shopClosedText(shop)}  •  Hours {shop.openTime || '09:00'}–{shop.closeTime || '23:00'}
            </Text>
            {shop.busyMode ? (
              <Text style={{ color: '#8A6D1F', fontWeight: '800', marginTop: 4 }}>Busy right now — delivery may take a little longer.</Text>
            ) : null}
            {shop.offerText ? (
              <Text style={{ color: C.green, fontWeight: '800', marginTop: 4 }}>{shop.offerText}</Text>
            ) : null}
            {!openNow ? (
              <Text style={{ color: C.red, fontWeight: '800', marginTop: 4 }}>
                This shop is closed right now. You can browse the menu, but ordering opens at {shop.openTime || '09:00'}.
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
              {info.count > 0 ? (
                <>
                  <StarRow stars={Math.round(info.avg)} />
                  <Text style={[s.heroSub, { marginTop: 0, marginLeft: 6 }]}>
                    {info.avg.toFixed(1)} ({info.count} rating{info.count === 1 ? '' : 's'})
                  </Text>
                </>
              ) : (
                <Text style={[s.heroSub, { marginTop: 0 }]}>New shop — no ratings yet</Text>
              )}
            </View>
          </View>
        </View>
        <Text style={s.section}>Menu</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
          {PRICE_FILTERS.map((f) => (
            <Chip key={f.id} title={f.label} active={priceFilter === f.id} onPress={() => setPriceFilter(f.id)} />
          ))}
        </ScrollView>
        {allItems.length === 0 ? (
          <Empty icon="restaurant-outline" title="Menu coming soon" sub="This shop has not added items yet." />
        ) : items.length === 0 ? (
          <Empty icon="pricetag-outline" title="Nothing in this price range" sub="Try another price filter." />
        ) : (
          items.map((item) => {
            const disc = discountedPrice(item);
            const hasDisc = disc < item.price;
            return (
            <View key={item.id} style={s.menuRow}>
              <Image source={{ uri: itemPhoto(item) }} style={s.menuThumb} resizeMode="cover" />
              <View style={{ flex: 1 }}>
                <Text style={s.menuName}>{item.name}{item.popular ? '  ★' : ''}</Text>
                <Text style={s.shopTag}>{item.desc}</Text>
                {hasDisc ? (
                  <Text style={{ marginTop: 4 }}>
                    <Text style={{ color: C.muted, textDecorationLine: 'line-through' }}>{rs(item.price)}</Text>
                    <Text style={{ color: C.brand, fontWeight: '800' }}>  {rs(disc)}</Text>
                    <Text style={{ color: C.green, fontWeight: '800', fontSize: 12 }}>  {item.discountPercent}% OFF</Text>
                  </Text>
                ) : (
                  <Text style={s.price}>{rs(item.price)}</Text>
                )}
                {!item.available ? <Text style={{ color: C.red, fontSize: 12, fontWeight: '700' }}>Unavailable</Text> : null}
              </View>
              <View style={s.qtyBox}>
                <Pressable onPress={() => setQty(item, -1)} style={s.qtyBtn}><Text style={s.qtyBtnText}>−</Text></Pressable>
                <Text style={s.qtyNum}>{cart[item.id] || 0}</Text>
                <Pressable
                  onPress={() => {
                    if (!item.available) return;
                    if (!openNow) {
                      Alert.alert('Shop closed', 'This shop is closed right now. Ordering opens at ' + (shop.openTime || '09:00') + '.');
                      return;
                    }
                    setQty(item, 1);
                  }}
                  style={s.qtyBtn}
                ><Text style={s.qtyBtnText}>+</Text></Pressable>
              </View>
            </View>
            );
          })
        )}

        <Text style={s.section}>Customer reviews</Text>
        {reviews.length === 0 ? (
          <Text style={s.meta}>No reviews yet. Be the first to rate this shop after your order.</Text>
        ) : (
          reviews.map((r) => (
            <View key={r.id} style={s.card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '800', color: C.ink }}>{r.customerName}</Text>
                <StarRow stars={r.stars} />
              </View>
              {r.text ? <Text style={{ color: C.ink, marginTop: 6 }}>{r.text}</Text> : null}
              <Text style={[s.meta, { marginTop: 4 }]}>{new Date(r.at).toLocaleDateString()}</Text>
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

function Checkout({ db, user, shop, custArea, custCoords, cart, setCart, placeOrder, goBack }) {
  const [payment, setPayment] = useState('cash');
  const [txnId, setTxnId] = useState('');
  const [addressText, setAddressText] = useState('');
  const [note, setNote] = useState('');
  const [dropCoords, setDropCoords] = useState(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [when, setWhen] = useState('now'); // now | later
  const [schedDay, setSchedDay] = useState(0); // 0 = today, 1 = tomorrow
  const [schedMins, setSchedMins] = useState(null);
  const saved = db.addresses[user.phone] || [];
  const km = distanceKm(custCoords || areaById(custArea), shopCoords(shop));
  const fees = feeBreakdown(shop, km);
  const fee = fees.total;
  const openNow = isShopOpenNow(shop);
  const lines = db.menu
    .filter((i) => i.shopId === shop.id && !i.deleted && cart[i.id])
    .map((i) => ({ item: i, qty: cart[i.id] }));
  const subtotal = lines.reduce((s2, l) => s2 + discountedPrice(l.item) * l.qty, 0);
  const total = subtotal + fee;
  const belowMin = subtotal < shop.minOrder;
  const needsTxn = payment !== 'cash';

  // Scheduled-order slots: every 30 min inside shop hours.
  const slotMins = (() => {
    const start = timeToMins(shop.openTime || '09:00');
    const end = timeToMins(shop.closeTime || '23:00');
    const out = [];
    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const ranges = end > start ? [[start, end]] : [[start, 1440], [0, end]]; // overnight hours
    ranges.forEach(([a, b]) => {
      for (let m = a; m < b; m += 30) {
        if (schedDay === 0 && m <= nowMins + 30) continue; // at least 30 min ahead today
        out.push(m);
      }
    });
    return out;
  })();
  const scheduledFor = when === 'later' && schedMins != null
    ? (() => {
        const d = new Date();
        d.setDate(d.getDate() + schedDay);
        d.setHours(Math.floor(schedMins / 60), schedMins % 60, 0, 0);
        return d.getTime();
      })()
    : null;

  async function captureGps() {
    setGpsBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Location off', 'Location permission was not granted. The rider will use your area centre instead.');
        setGpsBusy(false);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      setDropCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      Alert.alert('Location captured', 'Your exact drop point will be shown to the rider on the live map.');
    } catch (e) {
      Alert.alert('Location unavailable', 'Could not read GPS. The rider will use your area centre instead.');
    }
    setGpsBusy(false);
  }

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
            <Text style={{ fontWeight: '700', color: C.ink }}>{rs(discountedPrice(item) * qty)}</Text>
          </View>
        ))}
        <View style={s.lineRow}><Text style={{ flex: 1, color: C.muted }}>Delivery fee ({km.toFixed(1)} km)</Text><Text>{rs(fees.base)}</Text></View>
        {fees.surge > 0 ? (
          <View style={s.lineRow}><Text style={{ flex: 1, color: C.brand }}>Peak time fee</Text><Text style={{ color: C.brand }}>{rs(fees.surge)}</Text></View>
        ) : null}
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
        <Pressable
          key={a.id}
          onPress={() => {
            setAddressText(a.text);
            if (a.lat != null && a.lng != null) setDropCoords({ lat: a.lat, lng: a.lng });
          }}
          style={s.savedAddr}
        >
          <Ionicons name="home-outline" size={16} color={C.brand} />
          <Text style={{ marginLeft: 8, color: C.ink }}>{a.label}: {a.text}</Text>
        </Pressable>
      ))}
      <Field label="Address (house / street / mohalla)" placeholder="e.g. House 12, Street 3, Near Jamia Masjid" value={addressText} onChangeText={setAddressText} />
      <Text style={[s.meta, { marginBottom: 8 }]}>Area: {areaById(custArea).name}  •  Estimated delivery {etaForShop(shop, km)} min</Text>

      <Text style={s.section}>Delivery time</Text>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
        <Chip title="Order now" icon="flash-outline" active={when === 'now'} onPress={() => setWhen('now')} />
        <Chip title="Order for later" icon="time-outline" active={when === 'later'} onPress={() => setWhen('later')} />
      </View>
      {when === 'later' ? (
        <View style={s.card}>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
            <Chip title="Today" active={schedDay === 0} onPress={() => { setSchedDay(0); setSchedMins(null); }} />
            <Chip title="Tomorrow" active={schedDay === 1} onPress={() => { setSchedDay(1); setSchedMins(null); }} />
          </View>
          {slotMins.length === 0 ? (
            <Text style={s.meta}>No time slots left today — please choose Tomorrow.</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {slotMins.map((m) => (
                <Chip key={m} title={minsToTime(m)} active={schedMins === m} onPress={() => setSchedMins(m)} />
              ))}
            </ScrollView>
          )}
          {scheduledFor ? (
            <Text style={{ color: C.green, fontWeight: '700', marginTop: 8 }}>
              Scheduled for {fmtDateTime(scheduledFor)}
            </Text>
          ) : (
            <Text style={[s.meta, { marginTop: 8 }]}>Pick a time slot above.</Text>
          )}
        </View>
      ) : null}
      {!openNow && when === 'now' ? (
        <Text style={{ color: C.red, fontWeight: '700', marginBottom: 8 }}>
          This shop is closed right now (opens at {shop.openTime || '09:00'}). You can place a scheduled order for later instead.
        </Text>
      ) : null}
      <Btn
        title={dropCoords ? 'GPS drop point captured ✓' : gpsBusy ? 'Reading GPS…' : 'Use my GPS location (exact drop point)'}
        icon="navigate-outline"
        onPress={captureGps}
        disabled={gpsBusy}
        style={{ backgroundColor: dropCoords ? C.green : C.ink, marginBottom: 12 }}
      />
      <Field label="Note for rider (optional)" placeholder="e.g. Call on arrival" value={note} onChangeText={setNote} />

      <Text style={s.section}>Payment method</Text>
      {PAYMENT_METHODS.map((p) => (
        <Pressable key={p.id} onPress={() => setPayment(p.id)} style={[s.payRow, payment === p.id && s.payRowActive]}>
          <Ionicons name={p.icon} size={20} color={C.brand} />
          <Text style={{ flex: 1, marginLeft: 10, color: C.ink, fontWeight: '600' }}>{p.name}</Text>
          <Ionicons name={payment === p.id ? 'radio-button-on' : 'radio-button-off'} size={20} color={C.brand} />
        </Pressable>
      ))}

      {needsTxn ? (
        <View style={s.payInfoBox}>
          <Text style={{ color: C.ink, fontWeight: '800' }}>
            Send {rs(total)} to {PAYMENT_ACCOUNT.number} ({PAYMENT_ACCOUNT.name})
          </Text>
          <Text style={[s.meta, { marginTop: 4 }]}>
            Pay via {payment === 'easypaisa' ? 'Easypaisa' : 'JazzCash'} to the number above, then enter
            your transaction ID below. The shop will verify it before your order is confirmed as paid.
          </Text>
          <View style={{ marginTop: 10 }}>
            <Field
              label="Transaction ID"
              placeholder="e.g. 12345678901"
              value={txnId}
              onChangeText={setTxnId}
              autoCapitalize="characters"
            />
          </View>
        </View>
      ) : (
        <Text style={[s.meta, { marginTop: 4 }]}>Pay {rs(total)} in cash to the rider when your order arrives.</Text>
      )}

      <Btn
        title={when === 'later' ? 'Place scheduled order' : 'Place order'}
        icon="bag-check-outline"
        disabled={
          belowMin || lines.length === 0 || (needsTxn && !txnId.trim()) ||
          (when === 'now' && !openNow) || (when === 'later' && !scheduledFor)
        }
        onPress={() => {
          if (!addressText.trim()) return Alert.alert('Address required', 'Please enter your delivery address.');
          if (needsTxn && !txnId.trim()) {
            return Alert.alert('Transaction ID required', 'Please enter the transaction ID of your payment.');
          }
          if (when === 'now' && !openNow) {
            return Alert.alert('Shop closed', 'This shop is closed right now. Please choose "Order for later".');
          }
          if (when === 'later' && !scheduledFor) {
            return Alert.alert('Pick a time', 'Please pick a delivery time slot.');
          }
          placeOrder({
            shopId: shop.id,
            lines: lines.map((l) => ({
              itemId: l.item.id, name: l.item.name,
              price: discountedPrice(l.item), originalPrice: l.item.price, qty: l.qty,
            })),
            subtotal, fee, surgeFee: fees.surge, total, payment,
            paymentMethod: payment,
            paymentTxnId: needsTxn ? txnId.trim() : '',
            paymentStatus: needsTxn ? 'pending_verification' : 'cod',
            dropLat: dropCoords ? dropCoords.lat : null,
            dropLng: dropCoords ? dropCoords.lng : null,
            address: addressText.trim(), areaId: custArea, note: note.trim(),
            scheduledFor: when === 'later' ? scheduledFor : null,
            etaMins: etaForShop(shop, km),
            distanceKm: Math.round(km * 10) / 10,
          });
          setCart({});
        }}
        style={{ marginTop: 16 }}
      />
    </ScrollView>
  );
}

function buildMapHtml(order, shop) {
  const shopArea = areaById(shop ? shop.areaId : order.areaId);
  const custArea = areaById(order.areaId);
  const shopPos = shop && shop.lat ? [shop.lat, shop.lng] : [shopArea.lat, shopArea.lng];
  const custPos = order.dropLat ? [order.dropLat, order.dropLng] : [custArea.lat, custArea.lng];
  const riderPos = order.riderLocation ? [order.riderLocation.lat, order.riderLocation.lng] : null;
  const center = riderPos || shopPos;
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>html,body,#map{height:100%;margin:0;padding:0;background:#FDF1E7}</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  function pin(bg, label) {
    return L.divIcon({
      className: '',
      html: '<div style="background:' + bg + ';color:#fff;border-radius:50%;width:30px;height:30px;display:flex;align-items:center;justify-content:center;font-size:16px;border:2px solid #C9A227;box-shadow:0 1px 4px rgba(0,0,0,.35)">' + label + '</div>',
      iconSize: [30, 30],
      iconAnchor: [15, 15]
    });
  }
  var map = L.map('map').setView([${center[0]}, ${center[1]}], 13);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19
  }).addTo(map);
  L.marker([${shopPos[0]}, ${shopPos[1]}], { icon: pin('#9E1B32', '🏪') }).addTo(map).bindPopup('Shop');
  L.marker([${custPos[0]}, ${custPos[1]}], { icon: pin('#1E7A46', '🏠') }).addTo(map).bindPopup('You');
  var riderMarker = ${riderPos ? `L.marker([${riderPos[0]}, ${riderPos[1]}], { icon: pin('#2B1A1E', '🛵') }).addTo(map).bindPopup('Rider')` : 'null'};
  window.moveRider = function (lat, lng) {
    if (!riderMarker) {
      riderMarker = L.marker([lat, lng], { icon: pin('#2B1A1E', '🛵') }).addTo(map).bindPopup('Rider');
    } else {
      riderMarker.setLatLng([lat, lng]);
    }
    map.panTo([lat, lng]);
  };
  var pts = [[${shopPos[0]}, ${shopPos[1]}], [${custPos[0]}, ${custPos[1]}]];
  if (riderMarker) pts.push(riderMarker.getLatLng());
  map.fitBounds(pts, { padding: [36, 36] });
</script>
</body>
</html>`;
}

function LiveMap({ order, db }) {
  const shop = db.shops.find((sh) => sh.id === order.shopId);
  const webRef = useRef(null);
  // HTML is built once per order; rider movement is injected as JS.
  const html = useMemo(() => buildMapHtml(order, shop), [order.id]);
  const rl = order.riderLocation;

  useEffect(() => {
    if (rl && webRef.current) {
      webRef.current.injectJavaScript(
        'window.moveRider && window.moveRider(' + rl.lat + ', ' + rl.lng + '); true;'
      );
    }
  }, [rl && rl.lat, rl && rl.lng]);

  return (
    <View style={{ marginVertical: 8 }}>
      <View style={s.mapWrap}>
        <WebView
          ref={webRef}
          source={{ html }}
          style={{ flex: 1 }}
          javaScriptEnabled
          domStorageEnabled
          originWhitelist={['*']}
        />
      </View>
      <Text style={[s.meta, { marginTop: 6 }]}>
        {rl
          ? 'Rider location updated ' + timeAgo(rl.at) + '  •  🏪 Shop  •  🛵 Rider  •  🏠 You'
          : 'Waiting for rider location… the map will update live once the rider starts moving.'}
      </Text>
    </View>
  );
}

function TrackingView({ order, db }) {
  const terminal = order.status === 'Cancelled' || order.status === 'Rejected';
  const stepIdx = Math.max(0, ORDER_STEPS.indexOf(order.status));
  const riderUser = order.riderPhone ? db.users[order.riderPhone] : null;
  const showMap = order.status === 'On the way' || !!order.riderLocation;
  const hist = {};
  (order.statusHistory || []).forEach((h) => { hist[h.status] = h.at; });
  if (!hist.Placed && order.createdAt) hist.Placed = order.createdAt;
  const riderRatingInfo = (() => {
    if (!order.riderPhone) return null;
    const rated = db.orders.filter((o) => o.riderPhone === order.riderPhone && o.riderRating);
    if (!rated.length) return null;
    const avg = rated.reduce((a, o) => a + o.riderRating, 0) / rated.length;
    return { avg: Math.round(avg * 10) / 10, count: rated.length };
  })();
  return (
    <View>
      {order.scheduledFor && order.status !== 'Delivered' && !terminal ? (
        <View style={[s.warnBanner, { marginTop: 0, marginBottom: 8 }]}>
          <Ionicons name="time-outline" size={16} color="#8A6D1F" />
          <Text style={s.warnText}>Scheduled order — delivery at {fmtDateTime(order.scheduledFor)}</Text>
        </View>
      ) : null}
      {terminal ? (
        <View style={[s.warnBanner, { marginTop: 0, marginBottom: 8 }]}>
          <Ionicons name="close-circle-outline" size={16} color={C.red} />
          <Text style={[s.warnText, { color: C.red }]}>
            {order.status === 'Cancelled' ? 'Order cancelled' : 'Order rejected by shop'}
            {order.cancelReason ? ' — ' + order.cancelReason : ''}
            {order.rejectReason ? ' — ' + order.rejectReason : ''}
          </Text>
        </View>
      ) : (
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
            {hist[st] ? <Text style={[s.trackLabel, { fontSize: 8 }]}>{fmtTime(hist[st])}</Text> : null}
          </View>
        ))}
      </View>
      )}
      {!terminal && order.status !== 'Delivered' && order.etaMins ? (
        <Text style={[s.meta, { marginBottom: 6 }]}>Estimated delivery time: about {order.etaMins} min from order time</Text>
      ) : null}
      {showMap ? (
        <LiveMap order={order} db={db} />
      ) : order.status !== 'Delivered' && order.status !== 'Rejected' ? (
        <View style={s.mapBox}>
          <Ionicons name="map-outline" size={30} color={C.brand} />
          <Text style={{ color: C.ink, fontWeight: '700', marginTop: 6 }}>Live map starts when the rider picks up your order</Text>
          <Text style={s.meta}>From {order.shopName} to {areaById(order.areaId).name}</Text>
        </View>
      ) : null}
      {riderUser ? (
        <View style={s.riderCard}>
          <View style={s.avatar}><Text style={s.avatarText}>{riderUser.name.slice(0, 1)}</Text></View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={{ fontWeight: '800', color: C.ink }}>
              {riderUser.name} {riderUser.rider?.verified ? '✓ Verified' : ''}
            </Text>
            <Text style={s.meta}>Bike {riderUser.rider?.bike || '—'}  •  {riderUser.phone}</Text>
            {riderRatingInfo ? (
              <Text style={s.meta}>Rider rating {riderRatingInfo.avg.toFixed(1)} ({riderRatingInfo.count})</Text>
            ) : null}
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

function paymentStatusText(o) {
  const status = o.paymentStatus || (o.payment === 'cash' ? 'cod' : 'pending_verification');
  if (status === 'verified') return 'Payment verified ✓';
  if (status === 'pending_verification') {
    return 'Payment sent — waiting for shop verification' + (o.paymentTxnId ? ' (Txn ID ' + o.paymentTxnId + ')' : '');
  }
  return 'Pay cash on delivery';
}

function receiptText(order) {
  const lines = (order.lines || [])
    .map((l) => l.name + ' x' + l.qty + ' = ' + rs((l.price || 0) * (l.qty || 0)))
    .join('\n');
  return (
    'Layyah Food Delivery — Receipt\n' +
    'Order #' + order.number + ' • ' + order.shopName + '\n' +
    lines + '\n' +
    'Subtotal: ' + rs(order.subtotal) + '\n' +
    'Delivery fee: ' + rs(order.fee) + '\n' +
    'Total: ' + rs(order.total) + '\n' +
    'Payment: ' + ((PAYMENT_METHODS.find((x) => x.id === (order.paymentMethod || order.payment)) || {}).name || order.payment || '') + '\n' +
    (order.etaMins ? 'Estimated delivery: about ' + order.etaMins + ' min\n' : '') +
    'Status: ' + order.status
  );
}

function shareReceiptWhatsApp(order) {
  Linking.openURL('https://wa.me/?text=' + encodeURIComponent(receiptText(order)));
}

function sendReceiptToSupport(order) {
  Linking.openURL(
    'https://wa.me/' + SUPPORT_WHATSAPP + '?text=' +
      encodeURIComponent('Assalamualaikum, here is my order receipt:\n\n' + receiptText(order))
  );
}

function RateOrder({ order, user, onSubmit }) {
  const [stars, setStars] = useState(5);
  const [riderStars, setRiderStars] = useState(0);
  const [text, setText] = useState('');
  return (
    <View style={s.rateBox}>
      <Text style={{ fontWeight: '800', color: C.ink }}>Rate {order.shopName}</Text>
      <Text style={s.meta}>How was your order? Your rating helps other customers.</Text>
      <StarPicker value={stars} onChange={setStars} />
      {order.riderPhone ? (
        <>
          <Text style={{ fontWeight: '800', color: C.ink, marginTop: 6 }}>Rate your rider (optional)</Text>
          <StarPicker value={riderStars} onChange={setRiderStars} />
        </>
      ) : null}
      <Field
        label="Review (optional)"
        placeholder="e.g. Hot and fresh, fast delivery"
        value={text}
        onChangeText={setText}
        multiline
      />
      <Btn
        title="Submit rating"
        icon="star-outline"
        onPress={() =>
          onSubmit(
            {
              id: newId('rating'),
              orderId: order.id,
              shopId: order.shopId,
              customerPhone: user.phone,
              customerName: user.name,
              stars,
              text: text.trim(),
              at: Date.now(),
            },
            riderStars
          )
        }
      />
    </View>
  );
}

function CancelOrderBox({ order, onCancel }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(CANCEL_REASONS[0]);
  const [text, setText] = useState('');
  if (!open) {
    return (
      <Btn
        title="Cancel order"
        icon="close-circle-outline"
        onPress={() => setOpen(true)}
        style={{ marginTop: 12, backgroundColor: C.red }}
      />
    );
  }
  return (
    <View style={[s.rateBox, { borderColor: C.red }]}>
      <Text style={{ fontWeight: '800', color: C.ink }}>Cancel this order?</Text>
      <Text style={s.meta}>Tell us why (optional):</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 10 }}>
        {CANCEL_REASONS.map((r) => (
          <Chip key={r} title={r} active={reason === r} onPress={() => setReason(r)} />
        ))}
      </View>
      <Field label="Details (optional)" placeholder="Anything else?" value={text} onChangeText={setText} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn
          title="Yes, cancel order"
          onPress={() => onCancel(order, reason + (text.trim() ? ' — ' + text.trim() : ''))}
          style={{ flex: 1, backgroundColor: C.red }}
        />
        <Btn title="Keep order" onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: C.muted }} />
      </View>
    </View>
  );
}

function ComplaintBox({ order, user, existing, onSubmit }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState(COMPLAINT_CATEGORIES[0]);
  const [text, setText] = useState('');
  if (existing) {
    return (
      <View style={s.rateBox}>
        <Text style={{ fontWeight: '800', color: C.ink }}>Your complaint</Text>
        <Text style={s.meta}>{existing.category}  •  Status: {existing.status}</Text>
        {existing.text ? <Text style={{ color: C.ink, marginTop: 4 }}>{existing.text}</Text> : null}
        <Text style={[s.meta, { marginTop: 4 }]}>Our support team will contact you on WhatsApp.</Text>
      </View>
    );
  }
  if (!open) {
    return (
      <Btn
        title="Report a problem"
        icon="alert-circle-outline"
        onPress={() => setOpen(true)}
        style={{ marginTop: 12, backgroundColor: C.ink }}
      />
    );
  }
  return (
    <View style={s.rateBox}>
      <Text style={{ fontWeight: '800', color: C.ink }}>Report a problem</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 10 }}>
        {COMPLAINT_CATEGORIES.map((c) => (
          <Chip key={c} title={c} active={category === c} onPress={() => setCategory(c)} />
        ))}
      </View>
      <Field label="What happened?" placeholder="Describe the problem" value={text} onChangeText={setText} multiline />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn
          title="Send complaint"
          icon="send-outline"
          onPress={() => {
            onSubmit({
              id: newId('complaint'),
              orderId: order.id,
              orderNumber: order.number,
              shopId: order.shopId,
              shopName: order.shopName,
              customerPhone: user.phone,
              customerName: user.name,
              category,
              text: text.trim(),
              status: 'Open',
              at: Date.now(),
            });
            setOpen(false);
          }}
          style={{ flex: 1 }}
        />
        <Btn title="Cancel" onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: C.muted }} />
      </View>
    </View>
  );
}

function CustomerOrders({ db, user, reorder, setDb, updateOrder }) {
  const orders = db.orders.filter((o) => o.customerPhone === user.phone).slice().reverse();
  if (orders.length === 0) {
    return <Empty icon="receipt-outline" title="No orders yet" sub="Your orders will appear here with live tracking." />;
  }

  function submitRating(rating, riderStars) {
    if ((db.ratings || []).some((r) => r.orderId === rating.orderId)) {
      Alert.alert('Already rated', 'You have already rated this order. Thank you!');
      return;
    }
    let next = { ...db, ratings: [...(db.ratings || []), rating] };
    if (riderStars > 0) {
      next = {
        ...next,
        orders: next.orders.map((o) => (o.id === rating.orderId ? { ...o, riderRating: riderStars } : o)),
      };
    }
    setDb(next);
    Alert.alert('Thank you!', 'Your rating has been saved.');
  }

  function cancelOrder(order, reason) {
    updateOrder(order.id, { status: 'Cancelled', cancelReason: reason, cancelledBy: 'customer' });
    Alert.alert('Order cancelled', 'Order #' + order.number + ' has been cancelled.');
  }

  function submitComplaint(complaint) {
    setDb({ ...db, complaints: [...(db.complaints || []), complaint] });
    Alert.alert('Complaint sent', 'Thank you. Our support team will contact you on WhatsApp.');
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
      <Text style={s.cardTitle}>My orders</Text>
      {orders.map((o) => {
        const myRating = (db.ratings || []).find((r) => r.orderId === o.id);
        return (
        <View key={o.id} style={s.card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: C.ink }}>Order #{o.number}</Text>
            <Text style={{ color: o.status === 'Delivered' ? C.green : C.brand, fontWeight: '800' }}>{o.status}</Text>
          </View>
          <Text style={s.meta}>{o.shopName}  •  {new Date(o.createdAt).toLocaleString()}  •  {rs(o.total)}  •  {PAYMENT_METHODS.find((p) => p.id === (o.paymentMethod || o.payment))?.name}</Text>
          <Text style={[s.meta, { marginTop: 2, color: o.paymentStatus === 'verified' ? C.green : C.muted, fontWeight: '700' }]}>
            {paymentStatusText(o)}
          </Text>
          <Text style={[s.meta, { marginTop: 2 }]}>{o.lines.map((l) => l.name + ' ×' + l.qty).join(', ')}</Text>
          <View style={{ marginTop: 10 }}>
            <TrackingView order={o} db={db} />
          </View>
          {o.status === 'Placed' && <CancelOrderBox order={o} onCancel={cancelOrder} />}
          {o.status === 'Delivered' && (
            myRating ? (
              <View style={s.rateBox}>
                <Text style={{ fontWeight: '800', color: C.ink }}>Your rating</Text>
                <View style={{ marginTop: 6 }}><StarRow stars={myRating.stars} size={20} /></View>
                {o.riderRating ? (
                  <Text style={[s.meta, { marginTop: 4 }]}>Rider rating: {o.riderRating} ★</Text>
                ) : null}
                {myRating.text ? <Text style={{ color: C.ink, marginTop: 6 }}>{myRating.text}</Text> : null}
              </View>
            ) : (
              <RateOrder order={o} user={user} onSubmit={submitRating} />
            )
          )}
          {o.status === 'Delivered' && (
            <ComplaintBox
              order={o}
              user={user}
              existing={(db.complaints || []).find((c) => c.orderId === o.id)}
              onSubmit={submitComplaint}
            />
          )}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            <Btn title="WhatsApp receipt" icon="logo-whatsapp" onPress={() => shareReceiptWhatsApp(o)} style={{ flex: 1, backgroundColor: C.green }} />
            <Btn title="Receipt to support" icon="send-outline" onPress={() => sendReceiptToSupport(o)} style={{ flex: 1, backgroundColor: C.ink }} />
          </View>
          {o.status === 'Delivered' && (
            <Btn title="Order again" icon="repeat-outline" onPress={() => reorder(o)} style={{ marginTop: 12 }} />
          )}
        </View>
        );
      })}
    </ScrollView>
  );
}

// ───────────────────────────── Shop ─────────────────────────────

function ShopDashboard({ db, user, updateShop, updateOrder }) {
  const shop = db.shops.find((sh) => sh.id === user.shopId);
  if (!shop) return <Empty icon="storefront-outline" title="Shop not found" sub="Your shop profile is missing." />;
  const starts = periodStarts();
  const periodSales = (from) =>
    db.orders
      .filter((o) => o.shopId === shop.id && o.status === 'Delivered' && deliveredAt(o) >= from)
      .reduce((s2, o) => s2 + (o.subtotal || 0), 0);
  const periodOrders = (from) =>
    db.orders.filter((o) => o.shopId === shop.id && o.createdAt >= from && o.status !== 'Cancelled').length;
  const todaySales = periodSales(starts.day);
  const orders = db.orders
    .filter((o) => o.shopId === shop.id)
    .slice()
    .sort((a, b) => {
      // Upcoming scheduled orders first, then newest.
      const aS = a.scheduledFor && a.status !== 'Delivered' ? a.scheduledFor : null;
      const bS = b.scheduledFor && b.status !== 'Delivered' ? b.scheduledFor : null;
      if (aS && bS) return aS - bS;
      if (aS) return -1;
      if (bS) return 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  const pending = orders.filter((o) => o.status === 'Placed').length;
  const info = shopRatingInfo(db.ratings, shop);
  const shopReviews = (db.ratings || [])
    .filter((r) => r.shopId === shop.id)
    .slice()
    .reverse()
    .slice(0, 5);

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
      <Text style={s.cardTitle}>{shop.name}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={s.meta}>{shop.address}  •  {areaById(shop.areaId).name}  •  </Text>
        {info.count > 0 ? (
          <>
            <Stars rating={info.avg} />
            <Text style={s.meta}> ({info.count})</Text>
          </>
        ) : (
          <Text style={s.meta}>No ratings yet</Text>
        )}
      </View>

      <View style={s.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', color: C.ink, fontSize: 16 }}>{isShopOpenNow(shop) ? 'Shop is OPEN' : 'Shop is CLOSED'}</Text>
            <Text style={s.meta}>Hours {shop.openTime || '09:00'}–{shop.closeTime || '23:00'} • Customers can {isShopOpenNow(shop) ? '' : 'not '}order right now</Text>
          </View>
          <Switch value={shop.open} onValueChange={(v) => updateShop(shop.id, { open: v })} trackColor={{ true: C.green }} />
        </View>
        <View style={{ flexDirection: 'row', marginTop: 14 }}>
          <View style={s.statBox}><Text style={s.statNum}>{rs(todaySales)}</Text><Text style={s.meta}>Today's sales</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{orders.length}</Text><Text style={s.meta}>Total orders</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{pending}</Text><Text style={s.meta}>New orders</Text></View>
        </View>
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <View style={s.statBox}><Text style={s.statNum}>{rs(periodSales(starts.week))}</Text><Text style={s.meta}>This week ({periodOrders(starts.week)} orders)</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{rs(periodSales(starts.month))}</Text><Text style={s.meta}>This month ({periodOrders(starts.month)} orders)</Text></View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 14 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', color: C.ink }}>Busy mode</Text>
            <Text style={s.meta}>Adds {shop.busyMins != null ? shop.busyMins : 15} min to delivery estimates. Orders still come in.</Text>
          </View>
          <Switch value={!!shop.busyMode} onValueChange={(v) => updateShop(shop.id, { busyMode: v })} trackColor={{ true: C.gold }} />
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
            {o.scheduledFor && o.status !== 'Delivered' ? (
              <Text style={{ color: '#8A6D1F', fontWeight: '800', marginTop: 2 }}>Scheduled — {fmtDateTime(o.scheduledFor)}</Text>
            ) : null}
            <Text style={s.meta}>{o.customerName}  •  {o.customerPhone}</Text>
            <Text style={s.meta}>{o.address}, {areaById(o.areaId).name}</Text>
            <Text style={[s.meta, { marginTop: 4 }]}>{o.lines.map((l) => l.name + ' ×' + l.qty).join(', ')}</Text>
            <Text style={{ fontWeight: '700', color: C.ink, marginTop: 4 }}>
              {rs(o.total)}  •  {PAYMENT_METHODS.find((p) => p.id === (o.paymentMethod || o.payment))?.name}
            </Text>
            <Text style={[s.meta, { marginTop: 2, color: o.paymentStatus === 'verified' ? C.green : C.muted, fontWeight: '700' }]}>
              {paymentStatusText(o)}
            </Text>
            {o.note ? <Text style={s.meta}>Note: {o.note}</Text> : null}
            {o.paymentStatus === 'pending_verification' ? (
              <Btn
                title="Mark payment verified"
                icon="shield-checkmark-outline"
                onPress={() => updateOrder(o.id, { paymentStatus: 'verified' })}
                style={{ marginTop: 10, backgroundColor: C.green }}
              />
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {o.status === 'Placed' && (
                <>
                  <Btn title="Accept" icon="checkmark" onPress={() => updateOrder(o.id, { status: 'Accepted' })} style={{ flex: 1 }} />
                  <Btn
                    title="Reject"
                    onPress={() =>
                      Alert.alert('Reject order?', 'Choose a reason for the customer:', [
                        ...REJECT_REASONS.map((r) => ({
                          text: r,
                          onPress: () => updateOrder(o.id, { status: 'Rejected', rejectReason: r }),
                        })),
                        { text: 'Back', style: 'cancel' },
                      ])
                    }
                    style={{ flex: 1, backgroundColor: C.red }}
                  />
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
              {o.status === 'Rejected' && (
                <Text style={[s.meta, { color: C.red }]}>Rejected{o.rejectReason ? ' — ' + o.rejectReason : ''}.</Text>
              )}
              {o.status === 'Cancelled' && (
                <Text style={[s.meta, { color: C.red }]}>Cancelled by customer{o.cancelReason ? ' — ' + o.cancelReason : ''}.</Text>
              )}
            </View>
          </View>
        ))
      )}

      <Text style={s.section}>Customer reviews</Text>
      {shopReviews.length === 0 ? (
        <Text style={s.meta}>No reviews yet. Customers can rate your shop after delivery.</Text>
      ) : (
        shopReviews.map((r) => (
          <View key={r.id} style={s.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', color: C.ink }}>{r.customerName}</Text>
              <StarRow stars={r.stars} />
            </View>
            {r.text ? <Text style={{ color: C.ink, marginTop: 6 }}>{r.text}</Text> : null}
            <Text style={[s.meta, { marginTop: 4 }]}>{new Date(r.at).toLocaleDateString()}</Text>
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
  const [discount, setDiscount] = useState('');
  const [photo, setPhoto] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  if (!shop) return <Empty icon="storefront-outline" title="Shop not found" sub="" />;
  const items = db.menu.filter((i) => i.shopId === shop.id && !i.deleted);

  function patchShop(patch) {
    setDb({ ...db, shops: db.shops.map((sh) => (sh.id === shop.id ? { ...sh, ...patch } : sh)) });
  }

  async function addPhoto() {
    setPhotoBusy(true);
    const uri = await pickPhotoBase64();
    setPhotoBusy(false);
    if (uri) { setPhoto(uri); setPhotoUrl(''); }
  }

  function saveItem() {
    const p = parseInt(price, 10);
    if (!name.trim() || !p) return Alert.alert('Missing details', 'Enter item name and a valid price.');
    const disc = Math.min(90, Math.max(0, parseInt(discount, 10) || 0));
    const finalPhoto = photo || photoUrl.trim() || '';
    let menu;
    if (editId) {
      menu = db.menu.map((i) => (i.id === editId
        ? { ...i, name: name.trim(), price: p, desc: desc.trim(), discountPercent: disc, photo: finalPhoto || i.photo || '' }
        : i));
    } else {
      menu = [...db.menu, { id: newId('item'), shopId: shop.id, name: name.trim(), price: p, desc: desc.trim(), popular: false, available: true, discountPercent: disc, photo: finalPhoto }];
    }
    setDb({ ...db, menu });
    setShowForm(false); setEditId(null); setName(''); setPrice(''); setDesc(''); setDiscount(''); setPhoto(''); setPhotoUrl('');
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={[s.cardTitle, { flex: 1 }]}>My menu</Text>
        <Btn title="Add item" icon="add" onPress={() => { setShowForm(true); setEditId(null); setName(''); setPrice(''); setDesc(''); setDiscount(''); setPhoto(''); setPhotoUrl(''); }} style={{ paddingHorizontal: 14 }} />
      </View>

      {showForm && (
        <View style={s.card}>
          <Field label="Item name" placeholder="e.g. Chicken Biryani" value={name} onChangeText={setName} />
          <Field label="Price (Rs)" placeholder="350" keyboardType="number-pad" value={price} onChangeText={setPrice} />
          <Field label="Discount % (optional, 0–90)" placeholder="e.g. 20" keyboardType="number-pad" value={discount} onChangeText={setDiscount} />
          <Field label="Description" placeholder="Short description" value={desc} onChangeText={setDesc} />
          <Text style={s.label}>Item photo</Text>
          {photo || photoUrl ? (
            <Image source={{ uri: photo || photoUrl }} style={{ width: '100%', height: 140, borderRadius: 12, marginBottom: 10 }} resizeMode="cover" />
          ) : null}
          <Btn
            title={photoBusy ? 'Adding photo…' : 'Add photo from gallery'}
            icon="image-outline"
            onPress={addPhoto}
            disabled={photoBusy}
            style={{ backgroundColor: C.ink, marginBottom: 10 }}
          />
          <Field label="…or paste an image URL" placeholder="https://…" value={photoUrl} onChangeText={(t) => { setPhotoUrl(t); if (t.trim()) setPhoto(''); }} autoCapitalize="none" />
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
            <Image source={{ uri: itemPhoto(item) }} style={s.menuThumb} resizeMode="cover" />
            <View style={{ flex: 1 }}>
              <Text style={s.menuName}>{item.name}</Text>
              <Text style={s.shopTag}>{item.desc}</Text>
              {discountedPrice(item) < item.price ? (
                <Text style={{ marginTop: 4 }}>
                  <Text style={{ color: C.muted, textDecorationLine: 'line-through' }}>{rs(item.price)}</Text>
                  <Text style={{ color: C.brand, fontWeight: '800' }}>  {rs(discountedPrice(item))}</Text>
                  <Text style={{ color: C.green, fontWeight: '800', fontSize: 12 }}>  {item.discountPercent}% OFF</Text>
                </Text>
              ) : (
                <Text style={s.price}>{rs(item.price)}</Text>
              )}
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Switch
                value={item.available}
                onValueChange={(v) => setDb({ ...db, menu: db.menu.map((i) => (i.id === item.id ? { ...i, available: v } : i)) })}
                trackColor={{ true: C.green }}
              />
              <View style={{ flexDirection: 'row', marginTop: 6 }}>
                <Pressable onPress={() => { setEditId(item.id); setName(item.name); setPrice(String(item.price)); setDesc(item.desc || ''); setDiscount(item.discountPercent ? String(item.discountPercent) : ''); setPhoto(item.photo && String(item.photo).startsWith('data:') ? item.photo : ''); setPhotoUrl(item.photo && !String(item.photo).startsWith('data:') ? item.photo : ''); setShowForm(true); }} style={{ marginRight: 12 }}>
                  <Ionicons name="create-outline" size={20} color={C.brand} />
                </Pressable>
                <Pressable onPress={() => Alert.alert('Delete item', 'Delete "' + item.name + '"?', [
                  { text: 'Cancel' },
                  {
                    text: 'Delete', style: 'destructive',
                    // Soft-delete: Firestore rules reserve hard deletes for the
                    // admin, so the item is flagged deleted and hidden.
                    onPress: () => setDb({ ...db, menu: db.menu.map((i) => (i.id === item.id ? { ...i, deleted: true, available: false } : i)) }),
                  },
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
            if (!isNaN(v)) patchShop({ baseFee: v });
          }}
        />
        <Field
          label="Fee per km after 2 km (Rs)"
          keyboardType="number-pad"
          value={String(shop.feePerKm != null ? shop.feePerKm : 30)}
          onChangeText={(t) => {
            const v = parseInt(t, 10);
            if (!isNaN(v)) patchShop({ feePerKm: v });
          }}
        />
        <Field
          label="Preparation time (minutes)"
          keyboardType="number-pad"
          value={String(shop.prepMins != null ? shop.prepMins : 15)}
          onChangeText={(t) => {
            const v = parseInt(t, 10);
            if (!isNaN(v)) patchShop({ prepMins: v });
          }}
        />
        <Field
          label="Opening time (HH:MM, 24h)"
          placeholder="09:00"
          value={shop.openTime || '09:00'}
          onChangeText={(t) => { if (timeToMins(t) != null) patchShop({ openTime: t }); }}
        />
        <Field
          label="Closing time (HH:MM, 24h)"
          placeholder="23:00"
          value={shop.closeTime || '23:00'}
          onChangeText={(t) => { if (timeToMins(t) != null) patchShop({ closeTime: t }); }}
        />
        <Field
          label="Offer banner (optional, shown to customers)"
          placeholder="e.g. 20% OFF on all biryani today"
          value={shop.offerText || ''}
          onChangeText={(t) => patchShop({ offerText: t })}
        />
        <Field
          label="Busy mode extra minutes"
          keyboardType="number-pad"
          value={String(shop.busyMins != null ? shop.busyMins : 15)}
          onChangeText={(t) => {
            const v = parseInt(t, 10);
            if (!isNaN(v)) patchShop({ busyMins: v });
          }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', color: C.ink }}>Peak time fee</Text>
            <Text style={s.meta}>Higher delivery fee during your rush hours.</Text>
          </View>
          <Switch value={!!shop.surgeEnabled} onValueChange={(v) => patchShop({ surgeEnabled: v })} trackColor={{ true: C.gold }} />
        </View>
        {shop.surgeEnabled ? (
          <>
            <Field
              label="Peak fee increase %"
              keyboardType="number-pad"
              value={String(shop.surgePercent != null ? shop.surgePercent : 20)}
              onChangeText={(t) => {
                const v = parseInt(t, 10);
                if (!isNaN(v)) patchShop({ surgePercent: Math.min(200, Math.max(0, v)) });
              }}
            />
            <Field
              label="Peak starts (HH:MM)"
              placeholder="19:00"
              value={shop.peakStart || '19:00'}
              onChangeText={(t) => { if (timeToMins(t) != null) patchShop({ peakStart: t }); }}
            />
            <Field
              label="Peak ends (HH:MM)"
              placeholder="22:00"
              value={shop.peakEnd || '22:00'}
              onChangeText={(t) => { if (timeToMins(t) != null) patchShop({ peakEnd: t }); }}
            />
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}

// ───────────────────────────── Rider ─────────────────────────────

function RiderHome({ db, user, setDb, updateOrder }) {
  const me = db.users[user.phone];
  const rider = me?.rider || { bike: '', online: false, verified: false, earnings: 0 };
  const blocked = rider.blocked === true;
  const [cnicNumber, setCnicNumber] = useState(rider.cnicNumber || '');
  const [docBusy, setDocBusy] = useState('');
  const available = db.orders.filter(
    (o) => ['Accepted', 'Preparing'].includes(o.status) && !o.riderPhone
  );
  const mine = db.orders.filter((o) => o.riderPhone === user.phone && o.status === 'On the way');
  const delivered = db.orders.filter((o) => o.riderPhone === user.phone && o.status === 'Delivered');
  const earnings = delivered.reduce((s2, o) => s2 + o.fee, 0);
  const starts = periodStarts();
  const earnSince = (from) =>
    delivered.filter((o) => deliveredAt(o) >= from).reduce((s2, o) => s2 + (o.fee || 0), 0);
  const codPendingOrders = delivered.filter(
    (o) => (o.paymentStatus || 'cod') === 'cod' && !o.cashSubmittedAt
  );
  const codPending = codPendingOrders.reduce((s2, o) => s2 + (o.total || 0), 0);
  const myRatings = db.orders.filter((o) => o.riderPhone === user.phone && o.riderRating);
  const riderAvg = myRatings.length
    ? Math.round((myRatings.reduce((a, o) => a + o.riderRating, 0) / myRatings.length) * 10) / 10
    : null;

  function patchRider(patch) {
    setDb({
      ...db,
      users: { ...db.users, [user.phone]: { ...me, rider: { ...rider, ...patch } } },
    });
  }

  async function uploadDoc(kind) {
    setDocBusy(kind);
    const uri = await pickPhotoBase64();
    setDocBusy('');
    if (uri) patchRider(kind === 'cnic' ? { cnicPhoto: uri } : { bikePhoto: uri });
  }

  function markCashSubmitted() {
    const ids = codPendingOrders.map((o) => o.id);
    const now = Date.now();
    setDb({
      ...db,
      orders: db.orders.map((o) => (ids.includes(o.id) ? { ...o, cashSubmittedAt: now } : o)),
    });
    Alert.alert('Cash marked submitted', 'Your COD cash record has been updated. Thank you!');
  }

  function setOnline(v) {
    if (blocked) {
      Alert.alert('Account paused', 'Your rider account is paused by admin. Contact support 03706508036.');
      return;
    }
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
          <Switch value={!blocked && rider.online} onValueChange={setOnline} disabled={blocked} trackColor={{ true: C.green }} />
        </View>
        {blocked ? (
          <Text style={{ marginTop: 8, color: C.red, fontWeight: '800' }}>
            Your rider account is paused by admin. Contact support 03706508036.
          </Text>
        ) : (
          <Text style={{ marginTop: 8, color: rider.online ? C.green : C.muted, fontWeight: '700' }}>
            {rider.online ? 'You are ONLINE — new deliveries will appear below' : 'You are OFFLINE'}
          </Text>
        )}
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <View style={s.statBox}><Text style={s.statNum}>{rs(earnings)}</Text><Text style={s.meta}>Earnings</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{delivered.length}</Text><Text style={s.meta}>Deliveries done</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{available.length}</Text><Text style={s.meta}>Waiting orders</Text></View>
        </View>
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <View style={s.statBox}><Text style={s.statNum}>{rs(earnSince(starts.day))}</Text><Text style={s.meta}>Today</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{rs(earnSince(starts.week))}</Text><Text style={s.meta}>This week</Text></View>
          <View style={s.statBox}><Text style={s.statNum}>{rs(earnSince(starts.month))}</Text><Text style={s.meta}>This month</Text></View>
        </View>
        {riderAvg != null ? (
          <Text style={[s.meta, { marginTop: 8 }]}>Your rider rating: {riderAvg.toFixed(1)} ★ ({myRatings.length} ratings)</Text>
        ) : null}
      </View>

      <Text style={s.section}>COD cash</Text>
      <View style={s.card}>
        <Text style={{ fontWeight: '800', color: C.ink, fontSize: 16 }}>
          Cash to submit: {rs(codPending)}
        </Text>
        <Text style={[s.meta, { marginTop: 4 }]}>
          {codPendingOrders.length} delivered cash order(s) not yet submitted. Hand the cash to the shop/admin, then mark it here.
        </Text>
        <Btn
          title="Mark cash submitted"
          icon="cash-outline"
          onPress={markCashSubmitted}
          disabled={codPendingOrders.length === 0}
          style={{ marginTop: 12, backgroundColor: C.green }}
        />
      </View>

      <Text style={s.section}>My documents</Text>
      <View style={s.card}>
        <Text style={[s.meta, { marginBottom: 10 }]}>
          Upload your CNIC and bike photos so the admin can verify you faster.
          {(!rider.cnicPhoto || !rider.bikePhoto) ? ' Documents missing — please upload both.' : ' Both documents uploaded ✓'}
        </Text>
        <Field
          label="CNIC number"
          placeholder="e.g. 32103-1234567-1"
          value={cnicNumber}
          onChangeText={setCnicNumber}
          keyboardType="number-pad"
        />
        <Btn
          title="Save CNIC number"
          icon="card-outline"
          onPress={() => { patchRider({ cnicNumber: cnicNumber.trim() }); Alert.alert('Saved', 'CNIC number saved.'); }}
          style={{ marginBottom: 12 }}
        />
        {rider.cnicPhoto ? (
          <Image source={{ uri: rider.cnicPhoto }} style={{ width: '100%', height: 150, borderRadius: 12, marginBottom: 8 }} resizeMode="cover" />
        ) : null}
        <Btn
          title={docBusy === 'cnic' ? 'Uploading…' : rider.cnicPhoto ? 'Change CNIC photo' : 'Upload CNIC photo'}
          icon="camera-outline"
          onPress={() => uploadDoc('cnic')}
          disabled={!!docBusy}
          style={{ backgroundColor: C.ink, marginBottom: 10 }}
        />
        {rider.bikePhoto ? (
          <Image source={{ uri: rider.bikePhoto }} style={{ width: '100%', height: 150, borderRadius: 12, marginBottom: 8 }} resizeMode="cover" />
        ) : null}
        <Btn
          title={docBusy === 'bike' ? 'Uploading…' : rider.bikePhoto ? 'Change bike photo' : 'Upload bike photo'}
          icon="camera-outline"
          onPress={() => uploadDoc('bike')}
          disabled={!!docBusy}
          style={{ backgroundColor: C.ink }}
        />
      </View>

      {mine.length > 0 && <Text style={s.section}>Active delivery</Text>}
      {mine.map((o) => (
        <View key={o.id} style={[s.card, { borderColor: C.gold, borderWidth: 1.5 }]}>
          <Text style={{ fontWeight: '800', color: C.ink }}>Order #{o.number} — {o.shopName}</Text>
          <Text style={s.meta}>Pickup: {o.shopName}, {areaById(db.shops.find((sh) => sh.id === o.shopId)?.areaId || 'layyah-city').name}</Text>
          <Text style={s.meta}>Drop: {o.address}, {areaById(o.areaId).name}</Text>
          <Text style={s.meta}>Customer: {o.customerName}  •  {o.customerPhone}</Text>
          <Text style={{ fontWeight: '700', color: C.ink, marginTop: 4 }}>
            {o.paymentStatus === 'verified'
              ? 'Paid online (verified) — do not collect cash'
              : o.paymentStatus === 'pending_verification'
              ? 'Online payment pending verification — do not collect cash'
              : 'Collect ' + rs(o.total) + ' cash'}  •  Your fee {rs(o.fee)}
          </Text>
          <Text style={[s.meta, { marginTop: 4, color: C.green, fontWeight: '700' }]}>
            📍 Live location sharing is ON — the customer can see you on the map.
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <Btn title="Route" icon="navigate-outline" onPress={() => routeLink(o)} style={{ flex: 1, backgroundColor: C.ink }} />
            <Btn title="Delivered" icon="checkmark-done" onPress={() => updateOrder(o.id, { status: 'Delivered' })} style={{ flex: 1, backgroundColor: C.green }} />
          </View>
        </View>
      ))}

      <Text style={s.section}>Available deliveries</Text>
      {blocked ? (
        <Empty icon="pause-circle-outline" title="Rider account paused" sub="Your rider account is paused by admin. Contact support 03706508036." />
      ) : !rider.online ? (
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
              {o.scheduledFor ? (
                <Text style={{ color: '#8A6D1F', fontWeight: '800', marginTop: 2 }}>Scheduled — {fmtDateTime(o.scheduledFor)}</Text>
              ) : null}
              <Text style={s.meta}>Drop: {o.address}, {areaById(o.areaId).name}  •  {km.toFixed(1)} km</Text>
              <Text style={{ fontWeight: '700', color: C.green, marginTop: 4 }}>Delivery fee {rs(o.fee)}</Text>
              <Btn
                title="Accept delivery"
                icon="bicycle-outline"
                style={{ marginTop: 10 }}
                onPress={() => {
                  if (blocked) {
                    Alert.alert('Account paused', 'Your rider account is paused by admin. Contact support 03706508036.');
                    return;
                  }
                  updateOrder(o.id, { status: 'On the way', riderPhone: user.phone });
                }}
              />
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

// ───────────────────────────── Shop registration ─────────────────────────────

function RegisterShop({ user, onSubmit, goBack }) {
  const [shopName, setShopName] = useState('');
  const [shopCat, setShopCat] = useState('food');
  const [shopArea, setShopArea] = useState(user.areaId || 'layyah-city');
  const [shopAddress, setShopAddress] = useState('');
  const [tagline, setTagline] = useState('');
  const [coords, setCoords] = useState(null);
  const [gpsBusy, setGpsBusy] = useState(false);

  async function captureGps() {
    setGpsBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Location off', 'Location permission was not granted. Your shop will use the area centre on the map.');
        setGpsBusy(false);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      Alert.alert('Location captured', 'Your shop pin will be exact on the customer live map.');
    } catch (e) {
      Alert.alert('Location unavailable', 'Could not read GPS. Your shop will use the area centre on the map.');
    }
    setGpsBusy(false);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <Pressable onPress={goBack} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
        <Ionicons name="arrow-back" size={20} color={C.brand} />
        <Text style={{ color: C.brand, fontWeight: '700', marginLeft: 4 }}>Back</Text>
      </Pressable>
      <Text style={s.cardTitle}>Register your shop</Text>
      <Text style={s.cardSub}>
        Your shop will appear on the home screen for customers in Layyah. You can
        add menu items and prices right after registering.
      </Text>
      <View style={s.card}>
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
        <Field label="Tagline (optional)" placeholder="e.g. Chicken biryani, pulao and BBQ" value={tagline} onChangeText={setTagline} />
        <Btn
          title={coords ? 'Shop GPS captured ✓' : gpsBusy ? 'Reading GPS…' : 'Use shop GPS location (optional)'}
          icon="navigate-outline"
          onPress={captureGps}
          disabled={gpsBusy}
          style={{ backgroundColor: coords ? C.green : C.ink, marginBottom: 12 }}
        />
        <Btn
          title="Register shop"
          icon="storefront-outline"
          onPress={() => {
            if (!shopName.trim()) return Alert.alert('Shop name required', 'Please enter your shop name.');
            onSubmit({
              name: shopName.trim(),
              category: shopCat,
              areaId: shopArea,
              address: shopAddress.trim() || areaById(shopArea).name,
              tagline: tagline.trim() || 'New shop on Layyah Food Delivery',
              lat: coords ? coords.lat : null,
              lng: coords ? coords.lng : null,
            });
          }}
        />
      </View>
    </ScrollView>
  );
}

// ───────────────────────────── Profile & Support ─────────────────────────────

function ProfileScreen({ db, user, setDb, logout, cloudOk, onRegisterShop }) {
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

  const [addrCoords, setAddrCoords] = useState(null);
  const [addrGpsBusy, setAddrGpsBusy] = useState(false);

  async function captureAddrGps() {
    setAddrGpsBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Location off', 'Location permission was not granted. The address will use your area centre.');
        setAddrGpsBusy(false);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      setAddrCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      Alert.alert('Location captured', 'This exact point will be used for deliveries to this address.');
    } catch (e) {
      Alert.alert('Location unavailable', 'Could not read GPS right now.');
    }
    setAddrGpsBusy(false);
  }

  function addAddress() {
    if (!addrText.trim()) return Alert.alert('Address required', 'Enter the address text.');
    const next = {
      ...db,
      addresses: {
        ...db.addresses,
        [user.phone]: [...saved, {
          id: newId('addr'), label: addrLabel, text: addrText.trim(), areaId: user.areaId,
          lat: addrCoords ? addrCoords.lat : null, lng: addrCoords ? addrCoords.lng : null,
        }],
      },
    };
    setDb(next);
    setAddrText('');
    setAddrCoords(null);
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
          <Text style={s.section}>Own a shop?</Text>
          <View style={s.card}>
            <Text style={[s.meta, { marginBottom: 10 }]}>
              Register your restaurant, grocery, pharmacy or sweets shop and start
              receiving orders from Layyah customers.
            </Text>
            <Btn title="Register your shop" icon="storefront-outline" onPress={onRegisterShop} />
          </View>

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
          <Btn
            title={addrCoords ? 'GPS point captured ✓' : addrGpsBusy ? 'Reading GPS…' : 'Add GPS point for this address (optional)'}
            icon="navigate-outline"
            onPress={captureAddrGps}
            disabled={addrGpsBusy}
            style={{ backgroundColor: addrCoords ? C.green : C.ink, marginBottom: 10 }}
          />
          <Btn title="Save address" icon="bookmark-outline" onPress={addAddress} />
        </>
      )}

      <Text style={s.section}>Help & support</Text>
      <View style={s.card}>
        {db.supportNumber ? (
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
            <Btn title="Call support" icon="call-outline" onPress={() => Linking.openURL('tel:' + db.supportNumber)} style={{ flex: 1 }} />
            <Btn
              title="WhatsApp"
              icon="logo-whatsapp"
              onPress={() => Linking.openURL('https://wa.me/' + normalizePhone(db.supportNumber).replace(/[^0-9]/g, ''))}
              style={{ flex: 1, backgroundColor: C.green }}
            />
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
        Layyah Food Delivery v{APP_VERSION}  •  {PHONE_AUTH_ENABLED ? 'Real SMS OTP via Firebase' : 'Demo OTP mode — real SMS starts after Firebase Phone sign-in is enabled'}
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
  const [custCoords, setCustCoords] = useState(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [cloudOk, setCloudOk] = useState(true);
  const [registeringShop, setRegisteringShop] = useState(false);
  const dbRef = useRef(null);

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
          // Production cleanup: demo shops/menu from test builds must never
          // reach the UI. Filter them out and ask the cloud to delete them
          // (deletes succeed once the admin is signed in; until then the
          // local filter keeps the app clean).
          if (partial.shops) {
            const demoShops = partial.shops.filter((sh) => sh.demo);
            if (demoShops.length > 0) {
              next.shops = partial.shops.filter((sh) => !sh.demo);
              demoShops.forEach((sh) => removeDoc(COLLECTIONS.shops, sh.id));
              const demoIds = demoShops.map((sh) => sh.id);
              next.menu = (next.menu || []).filter((i) => !demoIds.includes(i.shopId));
              (partial.menu || [])
                .filter((i) => demoIds.includes(i.shopId))
                .forEach((i) => removeDoc(COLLECTIONS.menu, i.id));
            }
          }
          if (!next.supportNumber) next.supportNumber = SUPPORT_NUMBER;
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

  // Rider live tracking: while this rider has an "On the way" delivery,
  // watch GPS and write riderLocation onto the order (max 1 write / 5 s per
  // order). Orders sync via Firestore, so the customer's live map updates.
  // Watching stops automatically when no active delivery remains
  // (delivered / cancelled / logged out).
  const activeDeliveryIds =
    user && user.role === 'rider' && db
      ? db.orders
          .filter((o) => o.riderPhone === user.phone && o.status === 'On the way')
          .map((o) => o.id)
          .join(',')
      : '';

  useEffect(() => {
    if (!activeDeliveryIds) return undefined;
    let sub = null;
    let cancelled = false;
    const lastWrite = {};
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted' || cancelled) return;
        sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 5000,
            distanceInterval: 10,
          },
          (pos) => {
            const cur = dbRef.current;
            if (!cur) return;
            const now = Date.now();
            const ids = activeDeliveryIds.split(',');
            let changed = false;
            const orders = cur.orders.map((o) => {
              if (
                ids.includes(o.id) &&
                o.status === 'On the way' &&
                now - (lastWrite[o.id] || 0) >= 5000
              ) {
                lastWrite[o.id] = now;
                changed = true;
                return {
                  ...o,
                  riderLocation: {
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                    at: now,
                  },
                };
              }
              return o;
            });
            if (changed) setDb({ ...cur, orders });
          }
        );
        if (cancelled && sub) sub.remove();
      } catch (e) {
        // Location unavailable: tracking simply does not start.
      }
    })();
    return () => {
      cancelled = true;
      if (sub) sub.remove();
    };
  }, [activeDeliveryIds]);

  // Local notifications on order changes (customer / shop / rider).
  const prevOrdersRef = useRef(null);
  useEffect(() => {
    if (!db || !user) return;
    const prev = prevOrdersRef.current;
    prevOrdersRef.current = db.orders;
    if (!prev) return;
    const prevById = {};
    prev.forEach((o) => { prevById[o.id] = o; });
    db.orders.forEach((o) => {
      const before = prevById[o.id];
      if (user.role === 'customer' && o.customerPhone === user.phone) {
        if (before && before.status !== o.status) {
          if (o.status === 'Accepted') notifyLocal('Order accepted', o.shopName + ' accepted your order #' + o.number + '.');
          else if (o.status === 'On the way') notifyLocal('Order on the way', 'Your order #' + o.number + ' is on the way. Track it live in My Orders.');
          else if (o.status === 'Delivered') notifyLocal('Order delivered', 'Order #' + o.number + ' delivered. Enjoy your meal!');
          else if (o.status === 'Rejected') notifyLocal('Order rejected', o.shopName + ' could not take order #' + o.number + '.');
        }
      }
      if (user.role === 'shop' && o.shopId === user.shopId && !before && o.status === 'Placed') {
        notifyLocal('New order', 'Order #' + o.number + ' from ' + o.customerName + ' — ' + rs(o.total) + '.');
      }
      if (user.role === 'rider' && !before && ['Accepted', 'Preparing'].includes(o.status) && !o.riderPhone) {
        notifyLocal('New delivery available', 'Order #' + o.number + ' from ' + o.shopName + ' is waiting for a rider.');
      }
    });
  }, [db && db.orders, user && user.phone]);

  async function onLogin(u) {
    setSessionPhone(u.phone);
    setCustArea(u.areaId || 'layyah-city');
    setTab('home');
    await AsyncStorage.setItem('layyah-session', u.phone);
    // Store the Expo push token for future remote push (best effort).
    const token = await registerPushToken();
    if (token) {
      const cur = dbRef.current;
      if (cur && cur.users[u.phone] && cur.users[u.phone].pushToken !== token) {
        setDb({ ...cur, users: { ...cur.users, [u.phone]: { ...cur.users[u.phone], pushToken: token } } });
      }
    }
  }

  async function logout() {
    setSessionPhone(null);
    setOpenShopId(null);
    setCheckout(false);
    setRegisteringShop(false);
    setCart({});
    await AsyncStorage.removeItem('layyah-session');
  }

  function toggleFav(shopId) {
    const favs = db.favourites[user.phone] || [];
    const nextFavs = favs.includes(shopId) ? favs.filter((f) => f !== shopId) : [...favs, shopId];
    setDb({ ...db, favourites: { ...db.favourites, [user.phone]: nextFavs } });
  }

  function openShop(shop) {
    if (shop.active === false) {
      Alert.alert('Shop unavailable', 'This shop is not available right now.');
      return;
    }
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
    const dropArea = areaById(payload.areaId);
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
      paymentMethod: payload.paymentMethod || payload.payment,
      paymentTxnId: payload.paymentTxnId || '',
      paymentStatus: payload.paymentStatus || (payload.payment === 'cash' ? 'cod' : 'pending_verification'),
      dropLat: payload.dropLat != null ? payload.dropLat : dropArea.lat,
      dropLng: payload.dropLng != null ? payload.dropLng : dropArea.lng,
      riderLocation: null,
      address: payload.address,
      areaId: payload.areaId,
      note: payload.note,
      status: 'Placed',
      statusHistory: [{ status: 'Placed', at: Date.now() }],
      scheduledFor: payload.scheduledFor || null,
      etaMins: payload.etaMins || null,
      distanceKm: payload.distanceKm || null,
      surgeFee: payload.surgeFee || 0,
      riderPhone: null,
      createdAt: Date.now(),
    };
    setDb({ ...db, orders: [...db.orders, order] });
    setCheckout(false);
    setOpenShopId(null);
    setTab('orders');
    Alert.alert(
      order.scheduledFor ? 'Scheduled order placed' : 'Order placed',
      'Order #' + order.number + ' sent to ' + order.shopName +
        (order.scheduledFor ? ' for ' + fmtDateTime(order.scheduledFor) : '') +
        '. Track it in My Orders — you can send yourself a WhatsApp receipt from there.'
    );
  }

  function updateOrder(id, patch) {
    const cur = dbRef.current || db;
    setDb({
      ...cur,
      orders: cur.orders.map((o) => {
        if (o.id !== id) return o;
        const next = { ...o, ...patch };
        if (patch.status && patch.status !== o.status) {
          next.statusHistory = [...(o.statusHistory || []), { status: patch.status, at: Date.now() }];
        }
        return next;
      }),
    });
  }

  function updateShop(id, patch) {
    setDb({ ...db, shops: db.shops.map((sh) => (sh.id === id ? { ...sh, ...patch } : sh)) });
  }

  function registerShop(form) {
    const shop = {
      id: newId('shop'),
      ownerPhone: user.phone,
      name: form.name,
      category: form.category,
      areaId: form.areaId,
      address: form.address,
      tagline: form.tagline,
      lat: form.lat,
      lng: form.lng,
      rating: 5.0,
      open: true,
      active: true,
      minOrder: 200,
      baseFee: 100,
      radiusKm: 8,
      verified: false,
      ...shopDefaults(),
    };
    const updatedUser = { ...user, role: 'shop', shopId: shop.id };
    setDb({
      ...db,
      shops: [...db.shops, shop],
      users: { ...db.users, [user.phone]: updatedUser },
    });
    setRegisteringShop(false);
    setTab('menu');
    Alert.alert('Shop registered', shop.name + ' is now live. Add your menu items so customers can order.');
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

  const activeShop = openShopId
    ? db.shops.find((sh) => sh.id === openShopId && sh.active !== false)
    : null;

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
        {!updateDismissed && db.appMeta && isNewerVersion(db.appMeta.latestVersion, APP_VERSION) ? (
          <View style={[s.warnBanner, { marginHorizontal: 16 }]}>
            <Ionicons name="arrow-up-circle-outline" size={18} color="#8A6D1F" />
            <Text style={s.warnText}>
              Update available (v{db.appMeta.latestVersion}){db.appMeta.message ? ' — ' + db.appMeta.message : ''}
            </Text>
            <Pressable onPress={() => Linking.openURL(db.appMeta.updateUrl || DEFAULT_UPDATE_URL)}>
              <Text style={{ color: C.brand, fontWeight: '900', marginLeft: 8 }}>Update</Text>
            </Pressable>
            <Pressable onPress={() => setUpdateDismissed(true)}>
              <Ionicons name="close" size={18} color="#8A6D1F" style={{ marginLeft: 8 }} />
            </Pressable>
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          {user.role === 'customer' && registeringShop ? (
            <RegisterShop
              user={user}
              onSubmit={registerShop}
              goBack={() => setRegisteringShop(false)}
            />
          ) : user.role === 'customer' && checkout && activeShop ? (
            <Checkout
              db={db} user={user} shop={activeShop} custArea={custArea} custCoords={custCoords}
              cart={cart} setCart={setCart} placeOrder={placeOrder}
              goBack={() => setCheckout(false)}
            />
          ) : user.role === 'customer' && activeShop ? (
            <ShopDetail
              db={db} shop={activeShop} custArea={custArea} custCoords={custCoords} cart={cart} setCart={setCart}
              goBack={() => setOpenShopId(null)} goCart={() => setCheckout(true)}
            />
          ) : tab === 'profile' ? (
            <ProfileScreen
              db={db} user={user} setDb={setDb} logout={logout} cloudOk={cloudOk}
              onRegisterShop={() => { setRegisteringShop(true); setTab('home'); }}
            />
          ) : user.role === 'shop' && tab === 'menu' ? (
            <ShopMenu db={db} user={user} setDb={setDb} />
          ) : user.role === 'shop' ? (
            <ShopDashboard db={db} user={user} updateShop={updateShop} updateOrder={updateOrder} />
          ) : user.role === 'rider' ? (
            <RiderHome db={db} user={user} setDb={setDb} updateOrder={updateOrder} />
          ) : tab === 'orders' ? (
            <CustomerOrders db={db} user={user} reorder={reorder} setDb={setDb} updateOrder={updateOrder} />
          ) : (
            <CustomerHome
              db={db} user={user} custArea={custArea} setCustArea={setCustArea}
              custCoords={custCoords} setCustCoords={setCustCoords}
              openShop={openShop} toggleFav={toggleFav} cloudOk={cloudOk}
              onRegisterShop={() => setRegisteringShop(true)}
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
  mapWrap: {
    height: 250, borderRadius: 14, overflow: 'hidden',
    borderWidth: 1, borderColor: C.line, backgroundColor: '#FDF1E7',
  },
  payInfoBox: {
    backgroundColor: '#FFF8E6', borderWidth: 1, borderColor: C.gold,
    borderRadius: 14, padding: 14, marginTop: 6,
  },
  rateBox: {
    backgroundColor: '#FFF8E6', borderWidth: 1, borderColor: C.gold,
    borderRadius: 14, padding: 14, marginTop: 12,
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
