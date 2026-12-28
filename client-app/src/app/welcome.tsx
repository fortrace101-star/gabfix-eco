import { ArrowRight, CalendarCheck, ShieldCheck, Wallet } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/auth/brand-mark';
import { LogoBadge } from '@/components/brand/logo-badge';
import { useStatusBarStyle } from '@/hooks/use-status-bar-style';
import { auth, authSize, font, radius, size } from '@/theme';
import { pressHaptic } from '@/utils/haptics';

const PERKS = [
  { icon: ShieldCheck, title: 'Vetted technicians', detail: 'Background-checked and rated' },
  { icon: CalendarCheck, title: 'Flexible booking', detail: 'Choose the time that suits you' },
  { icon: Wallet, title: 'Secure payment', detail: 'Pay by Mobile Money or card' },
] as const;

/** First-run welcome: brand identity, one clear value line, three trust perks and one primary action. */
export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  useStatusBarStyle('light');

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={[auth.bgTop, auth.bgBottom]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <View style={styles.decor} pointerEvents="none">
        <View style={styles.decorRing} />
        <View style={styles.decorDisc} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + authSize.brandTop, paddingBottom: insets.bottom + 20 },
        ]}
        showsVerticalScrollIndicator={false}
        bounces={false}>
        <View style={styles.topBar}>
          <BrandMark size={36} textSize={15} />
        </View>

        <View style={styles.hero} accessible accessibilityLabel="Gabfix Home Solutions logo">
          <View style={styles.ringOuter}>
            <View style={styles.ringInner}>
              <LogoBadge size={132} />
            </View>
          </View>
        </View>

        <View style={styles.copy}>
          <Text style={styles.eyebrow} maxFontSizeMultiplier={1.3}>
            HOME SOLUTIONS, SIMPLIFIED
          </Text>
          <Text accessibilityRole="header" style={styles.heading} maxFontSizeMultiplier={1.3}>
            Welcome to{'\n'}
            <Text style={styles.accentHeading}>Gabfix Home Solutions</Text>
          </Text>
          <Text style={styles.body} maxFontSizeMultiplier={1.3}>
            Trusted, vetted technicians across Kampala. Book a time that works for you.
          </Text>
        </View>

        <View style={styles.perks}>
          {PERKS.map(({ icon: Icon, title, detail }, index) => (
            <View
              key={title}
              style={[styles.perk, index > 0 && styles.perkDivider]}
              accessible
              accessibilityLabel={`${title}. ${detail}`}>
              <View style={styles.perkIcon}>
                <Icon size={20} color={auth.accent} strokeWidth={1.8} />
              </View>
              <View style={styles.perkText}>
                <Text style={styles.perkTitle} maxFontSizeMultiplier={1.3}>
                  {title}
                </Text>
                <Text style={styles.perkDetail} maxFontSizeMultiplier={1.3}>
                  {detail}
                </Text>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Get started"
            onPress={() => {
              pressHaptic();
              router.replace('/sign-up');
            }}
            style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}>
            <Text style={styles.ctaLabel} maxFontSizeMultiplier={1.3}>
              Get Started
            </Text>
            <ArrowRight size={18} color={auth.onAccentText} strokeWidth={2.2} />
          </Pressable>

          <Pressable
            accessibilityRole="link"
            accessibilityLabel="I already have an account. Sign in"
            hitSlop={8}
            onPress={() => {
              pressHaptic();
              router.replace('/login');
            }}
            style={styles.secondary}>
            <Text style={styles.secondaryText} maxFontSizeMultiplier={1.3}>
              Already have an account? <Text style={styles.secondaryAccent}>Sign in</Text>
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: auth.bgTop, overflow: 'hidden' },
  decor: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  decorRing: {
    position: 'absolute',
    top: -140,
    right: -120,
    width: 340,
    height: 340,
    borderRadius: 170,
    borderWidth: 44,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  decorDisc: {
    position: 'absolute',
    top: 180,
    left: -90,
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: authSize.pageX,
    gap: 20,
  },
  topBar: { minHeight: 44, justifyContent: 'center' },
  hero: { alignItems: 'center', paddingVertical: 8 },
  ringOuter: {
    width: 196,
    height: 196,
    borderRadius: 98,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: auth.line,
  },
  ringInner: {
    width: 164,
    height: 164,
    borderRadius: 82,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  copy: { gap: 10 },
  eyebrow: {
    fontFamily: font.poppinsSemi,
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 1.4,
    color: auth.accent,
  },
  heading: {
    fontFamily: font.poppinsBold,
    fontSize: 28,
    lineHeight: 36,
    color: auth.text,
  },
  accentHeading: { color: auth.accent },
  body: {
    marginTop: 2,
    fontFamily: font.poppins,
    fontSize: 14,
    lineHeight: 21,
    color: auth.textSoft,
  },
  perks: {
    borderRadius: radius.card,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  perkDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: auth.line },
  perkIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  perkText: { flex: 1, gap: 1 },
  perkTitle: {
    fontFamily: font.poppinsSemi,
    fontSize: 13,
    lineHeight: 18,
    color: auth.text,
  },
  perkDetail: {
    fontFamily: font.poppins,
    fontSize: 12,
    lineHeight: 17,
    color: auth.textSoft,
  },
  actions: { marginTop: 'auto', gap: 14, paddingTop: 8 },
  cta: {
    height: size.button,
    borderRadius: authSize.radius,
    backgroundColor: auth.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  ctaPressed: { opacity: 0.9 },
  ctaLabel: {
    fontFamily: font.poppinsSemi,
    fontSize: 15,
    lineHeight: 20,
    color: auth.onAccentText,
  },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  secondaryText: {
    fontFamily: font.poppins,
    fontSize: 13,
    lineHeight: 18,
    color: auth.textSoft,
  },
  secondaryAccent: { fontFamily: font.poppinsSemi, color: auth.accent },
});
