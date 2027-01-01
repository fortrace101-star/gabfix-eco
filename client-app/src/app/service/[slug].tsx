import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Info,
  Share2,
  X,
} from 'lucide-react-native';
import { useState } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SummaryBar } from '@/components/booking/summary-bar';
import { ServiceHeroArt } from '@/components/service/service-hero-art';
import { ServicePhoto } from '@/components/service/service-photo';
import { ErrorState } from '@/components/ui/error-state';
import { OfflineNotice, OfflineState } from '@/components/ui/offline-state';
import { RetryHint } from '@/components/ui/retry-hint';
import { Skeleton } from '@/components/ui/skeleton';
import { isLabourOnlyPrice, serviceHourlyRate, servicePriceLabel } from '@/config/services';
import { extraIcon, serviceIcon } from '@/config/extra-icons';
import type { ServiceContent } from '@/config/service-content';
import { useServiceState } from '@/hooks/use-service';
import { useSession } from '@/store/session';
import { useServiceContent } from '@/hooks/use-service-content';
import { supportsNativeDriver } from '@/lib/animation';
import { bookingEntryRoute } from '@/lib/booking-stages';
import { hasApiBaseUrl } from '@/lib/config';
import { colors, font, radius, shadow, space, text } from '@/theme';
import { ugx } from '@/utils/format';



function ServiceLandingSkeleton({ onBack, top }: { onBack: () => void; top: number }) {
  return (
    <View style={styles.screen}>
      <View style={[styles.skeletonHero, { paddingTop: top + space[2] }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          onPress={onBack}
          style={styles.skeletonBack}>
          <ArrowLeft size={24} color={colors.text} strokeWidth={2} />
        </Pressable>
        <Skeleton style={[styles.skeletonLine, styles.skeletonEyebrow]} />
        <Skeleton style={[styles.skeletonLine, styles.skeletonTitle]} />
        <Skeleton style={[styles.skeletonLine, styles.skeletonCaption]} />
      </View>
      <View style={styles.skeletonBody}>
        <Skeleton style={styles.skeletonCard} />
        <Skeleton style={styles.skeletonCard} />
        <Skeleton style={[styles.skeletonLine, styles.skeletonHeading]} />
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} style={[styles.skeletonLine, styles.skeletonRow]} />
        ))}
        {Array.from({ length: 2 }, (_, index) => (
          <Skeleton key={`bullet-${index}`} style={[styles.skeletonLine, styles.skeletonRow]} />
        ))}
        <RetryHint />
      </View>
    </View>
  );
}

/** P7 Service landing. Editorial copy comes from `GET /services/{slug}` with a local fallback. */
export default function ServiceLandingScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const insets = useSafeAreaInsets();
  const {
    service,
    loading: serviceLoading,
    offline: serviceOffline,
    refresh: refreshService,
  } = useServiceState(slug);
  const session = useSession();
  const {
    content,
    loading,
    error,
    offline: contentOffline,
    refresh,
  } = useServiceContent(slug);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [scrollY] = useState(() => new Animated.Value(0));
  const heroShift = scrollY.interpolate({
    inputRange: [0, 360],
    outputRange: [0, 110],
    extrapolate: 'clamp',
  });
  // The compact bar fades in once the hero title has scrolled away.
  const headerOpacity = scrollY.interpolate({
    inputRange: [120, 220],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const headerShift = scrollY.interpolate({
    inputRange: [120, 220],
    outputRange: [-8, 0],
    extrapolate: 'clamp',
  });

  const isQuote = service?.pricingMode === 'quote';
  const isFixed = service?.pricingMode === 'fixed';

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/services');
  };

  const share = async () => {
    try {
      await Share.share({
        message: `Book ${service?.name ?? 'a cleaning'} on Gabfix: gabfix://service/${slug}`,
      });
    } catch {
      // The user dismissed the share sheet.
    }
  };

  const book = () => {
    // A typed number is not proof of ownership: booking waits for the SMS code.
    if (!session?.user?.phoneVerified) {
      router.push('/add-phone' as any);
      return;
    }
    router.push(bookingEntryRoute(slug, service));
  };

  if (loading || (serviceLoading && !content)) {
    return <ServiceLandingSkeleton onBack={goBack} top={insets.top} />;
  }

  if (!content) {
    return (
      <View style={styles.screen}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          onPress={goBack}
          style={[styles.emptyBack, { top: insets.top + space[2] }]}>
          <ArrowLeft size={24} color={colors.text} strokeWidth={2} />
        </Pressable>
        {hasApiBaseUrl && error ? (
          <OfflineState
            body={error}
            onRetry={() => {
              refresh();
              refreshService();
            }}
          />
        ) : (
          <ErrorState
            title="We couldn't load this service"
            body={error ?? 'The service may have been removed. Try again or browse the catalogue.'}
            onRetry={refresh}
            onContactSupport={() => router.push('/help/contact' as Href)}
          />
        )}
      </View>
    );
  }

  if (hasApiBaseUrl && !service) {
    return (
      <View style={styles.screen}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          onPress={goBack}
          style={[styles.emptyBack, { top: insets.top + space[2] }]}>
          <ArrowLeft size={24} color={colors.text} strokeWidth={2} />
        </Pressable>
        <OfflineState
          title="Price and service details are not available"
          body="Connect to load the latest price. Saved details show when available."
          onRetry={refreshService}
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scroll, { paddingBottom: 96 + insets.bottom }]}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: supportsNativeDriver,
        })}>
        <Animated.View style={{ transform: [{ translateY: heroShift }] }}>
          <LinearGradient
            colors={[colors.green700, colors.green500]}
            style={[styles.hero, { paddingTop: insets.top + space[2] }]}>
          <ServiceHeroArt />
          <ServicePhoto
            slug={slug}
            uri={content.heroImage}
            style={styles.heroImage}
            transition={200}
            priority="high"
            cacheField="hero"
          />
          <LinearGradient
            colors={['rgba(22,34,26,0.05)', 'rgba(20,60,29,0.72)']}
            style={styles.heroScrim}
            pointerEvents="none"
          />
          <View style={styles.heroBar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={8}
              onPress={goBack}
              style={styles.heroButton}>
              <ArrowLeft size={22} color={colors.green700} strokeWidth={2} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share this service"
              hitSlop={8}
              onPress={share}
              style={styles.heroButton}>
              <Share2 size={20} color={colors.green700} strokeWidth={2} />
            </Pressable>
          </View>

          <View style={styles.heroBody}>
            <View style={styles.heroIcon}>
              {(serviceIcon(content.heroIcon) as any).render && (serviceIcon(content.heroIcon) as any).render({ size: 30, color: colors.surface, strokeWidth: 2 })}
            </View>
            <Text style={styles.heroTitle} maxFontSizeMultiplier={1.2}>
              {service?.name ?? content.name ?? content.slug}
            </Text>
          </View>
          </LinearGradient>
        </Animated.View>

        <View style={styles.sheet}>
          {contentOffline || serviceOffline ? <OfflineNotice /> : null}
          <Text style={styles.intro} maxFontSizeMultiplier={1.3}>
            {content.intro}
          </Text>

          {content.durationLabel || content.areaLabel ? (
            <View style={styles.chips}>
              {content.durationLabel ? <View style={styles.chip}><Text style={styles.chipText}>{content.durationLabel}</Text></View> : null}
              {content.areaLabel ? <View style={styles.chip}><Text style={styles.chipText}>{content.areaLabel}</Text></View> : null}
            </View>
          ) : null}

          {content.includes.length || content.excludes.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.3}>
                What&apos;s included
              </Text>
              <View style={styles.card}>
                <View style={styles.checkGrid}>
                  {content.includes.map((item) => (
                    <View key={`inc-${item}`} style={styles.checkItem}>
                      <Check size={18} color={colors.success} strokeWidth={2.5} />
                      <Text style={styles.checkText} maxFontSizeMultiplier={1.3}>
                        {item}
                      </Text>
                    </View>
                  ))}
                </View>
                {content.includes.length && content.excludes.length ? <View style={styles.divider} /> : null}
                {content.excludes.length ? (
                  <>
                    <Text style={[styles.subheading, styles.sectionTitle]} maxFontSizeMultiplier={1.3}>
                      Not included
                    </Text>
                    <View style={styles.checkGrid}>
                      {content.excludes.map((item) => (
                        <View key={`exc-${item}`} style={styles.checkItem}>
                          <X size={18} color={colors.textMuted} strokeWidth={2} />
                          <Text style={[styles.checkText, styles.excludedText]} maxFontSizeMultiplier={1.3}>
                            {item}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </>
                ) : null}
              </View>
            </View>
          ) : null}

          {content.highlights?.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.3}>
                Good to know
              </Text>
              <View style={styles.card}>
                <View style={styles.checkGrid}>
                  {content.highlights.map((item) => (
                    <View key={`hi-${item}`} style={styles.checkItem}>
                      <Info size={18} color={colors.green700} strokeWidth={2} />
                      <Text style={styles.checkText} maxFontSizeMultiplier={1.3}>
                        {item}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          ) : null}

          {content.howItWorks?.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.3}>
                How it works
              </Text>
              <View style={styles.card}>
                {content.howItWorks.map((step, i) => (
                  <View key={i} style={styles.stepRow}>
                    <Text style={styles.stepNumber}>{i + 1}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.stepTitle}>{step.title}</Text>
                      {step.body ? <Text style={styles.stepBody}>{step.body}</Text> : null}
                    </View>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {content.prep?.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.3}>
                Before we arrive
              </Text>
              <View style={styles.card}>
                <View style={styles.checkGrid}>
                  {content.prep.map((item) => (
                    <View key={`prep-${item}`} style={styles.checkItem}>
                      <X size={18} color={colors.textMuted} strokeWidth={2} />
                      <Text style={styles.checkText} maxFontSizeMultiplier={1.3}>
                        {item}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          ) : null}

          {content.guarantee ? (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>{content.guarantee}</Text>
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.3}>
              Questions
            </Text>
            <View style={styles.card}>
              {content.faqs.map((faq, index) => {
                const open = openFaq === index;
                return (
                  <View key={faq.question}>
                    {index > 0 ? <View style={styles.divider} /> : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={faq.question}
                      accessibilityState={{ expanded: open }}
                      onPress={() => setOpenFaq(open ? null : index)}
                      style={styles.faqHeader}>
                      <Text style={styles.faqQuestion} maxFontSizeMultiplier={1.3}>
                        {faq.question}
                      </Text>
                      {open ? (
                        <ChevronUp size={20} color={colors.textMuted} strokeWidth={2} />
                      ) : (
                        <ChevronDown size={20} color={colors.textMuted} strokeWidth={2} />
                      )}
                    </Pressable>
                    {open ? (
                      <Text style={styles.faqAnswer} maxFontSizeMultiplier={1.3}>
                        {faq.answer}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        </View>
      </Animated.ScrollView>

      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.fadeHeader,
          {
            paddingTop: insets.top,
            opacity: headerOpacity,
            transform: [{ translateY: headerShift }],
          },
        ]}>
        <View style={styles.fadeBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={6}
            onPress={goBack}
            style={styles.fadeButton}>
            <ArrowLeft size={22} color={colors.text} strokeWidth={2} />
          </Pressable>
          <Text style={styles.fadeTitle} maxFontSizeMultiplier={1.2} numberOfLines={1}>
            {service?.name ?? content.slug}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share this service"
            hitSlop={6}
            onPress={share}
            style={styles.fadeButton}>
            <Share2 size={20} color={colors.text} strokeWidth={2} />
          </Pressable>
        </View>
      </Animated.View>

      <SummaryBar
        caption={
          content.ctaCaption ??
          (isQuote
            ? 'Quoted after your photos'
            : isLabourOnlyPrice(service)
              ? 'Labour only · parts/ materials extra'
              : isFixed
                ? 'Fixed price'
                : 'Hourly rate')
        }
        total={
          isFixed
            ? service && servicePriceLabel(service).startsWith('From ')
              ? 0
              : (service?.fixedPrice ?? 0)
            : serviceHourlyRate(service) ?? 0
        }
        valueLabel={
          isQuote
            ? 'Custom quote'
            : isFixed
              ? service?.fixedPrice
                ? servicePriceLabel(service).startsWith('From ')
                  ? servicePriceLabel(service)
                  : undefined
                : service
                  ? servicePriceLabel(service)
                  : 'Loading price'
              : serviceHourlyRate(service)
                ? undefined
                : service
                  ? servicePriceLabel(service)
                  : 'Loading price'
        }
        actionLabel={content.ctaLabel ?? (isQuote ? 'Get a quote' : 'Book now')}
        onPress={book}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingBottom: space[6] },
  hero: {
    minHeight: 250,
    paddingHorizontal: space[4],
    paddingBottom: space[6],
  },
  heroImage: { ...StyleSheet.absoluteFill },
  heroScrim: { ...StyleSheet.absoluteFill },
  heroBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fadeHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  fadeBar: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[2],
  },
  fadeButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fadeTitle: { ...text.h3, flex: 1, fontSize: 16 },
  heroButton: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBody: { flex: 1, justifyContent: 'flex-end', gap: space[2], marginTop: space[8] },
  heroIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.tile,
    backgroundColor: colors.whiteOverlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    fontFamily: font.heading,
    fontSize: 30,
    lineHeight: 36,
    color: colors.surface,
  },
  sheet: {
    marginTop: -20,
    paddingTop: space[6],
    paddingHorizontal: space[4],
    gap: space[6],
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'visible',
    zIndex: 1,
  },
  intro: { ...text.bodyL, color: colors.textMuted, marginTop: space[2] },
  section: { gap: space[3] },
  sectionTitle: { ...text.h2 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[3],
    ...shadow.card,
  },
  checkGrid: { gap: space[3] },
  checkItem: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  checkText: { ...text.body, flex: 1, lineHeight: 21 },
  excludedText: { color: colors.textMuted },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  subheading: { ...text.caption, fontFamily: font.bodySemi, color: colors.textMuted },
  faqHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    minHeight: 48,
  },
  faqQuestion: { ...text.bodyM, fontFamily: font.bodySemi, flex: 1 },
  faqAnswer: { ...text.caption, lineHeight: 20, paddingBottom: space[2] },
  emptyBack: { position: 'absolute', left: space[4], zIndex: 1, width: 44, height: 44 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginBottom: space[3] },
  chip: {
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipText: { ...text.caption, fontFamily: font.bodySemi },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  stepNumber: { ...text.h3, color: colors.green700, fontSize: 14, lineHeight: 18, width: 24 },
  stepTitle: { ...text.bodyM, fontFamily: font.bodySemi, flex: 1 },
  stepBody: { ...text.caption, flex: 1, marginTop: space[1] },
  banner: {
    marginTop: space[2],
    padding: space[3],
    backgroundColor: colors.successBg,
    borderRadius: radius.input,
  },
  bannerText: { ...text.bodyM, color: colors.green700, textAlign: 'center' },
  skeletonHero: {
    minHeight: 210,
    paddingHorizontal: space[4],
    gap: space[3],
    backgroundColor: colors.green50,
    borderBottomLeftRadius: radius.hero,
    borderBottomRightRadius: radius.hero,
  },
  skeletonBack: { width: 44, height: 44 },
  skeletonLine: { borderRadius: radius.input },
  skeletonEyebrow: { width: 110, height: 14 },
  skeletonTitle: { width: '72%', height: 30, marginTop: space[4] },
  skeletonCaption: { width: '88%', height: 18 },
  skeletonBody: { padding: space[4], gap: space[3] },
  skeletonCard: { height: 120, borderRadius: radius.card },
  skeletonHeading: { width: '45%', height: 22, marginTop: space[2] },
  skeletonRow: { height: 18 },
});
