// Gesture-driven card stack. Each card owns its shared values (keyed by id),
// a worklet-side lock prevents double-swipe races, and Like/Nope buttons
// drive the same fly-out animation through an imperative handle.

import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
} from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  runOnUI,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { RestaurantCard } from '@/components/RestaurantCard';
import { colors } from '@/theme/tokens';
import type { DeckCard, SwipeDirection } from '@/types';

const { width: SCREEN_W } = Dimensions.get('window');
const SWIPE_THRESHOLD = SCREEN_W * 0.28;
const FLING_VELOCITY = 800;
const FLY_OUT_X = SCREEN_W * 1.4;

export interface SwipeDeckHandle {
  swipeTop: (direction: SwipeDirection) => void;
}

interface SwipeCardHandle {
  fly: (direction: SwipeDirection) => void;
}

interface SwipeCardProps {
  card: DeckCard;
  isTop: boolean;
  stackIndex: number; // 0 = top
  onSwiped: (card: DeckCard, direction: SwipeDirection, visiblePhotoUrl: string | null) => void;
  onPressDetail: (card: DeckCard) => void;
}

const SwipeCard = forwardRef<SwipeCardHandle, SwipeCardProps>(
  ({ card, isTop, stackIndex, onSwiped, onPressDetail }, ref) => {
    const tx = useSharedValue(0);
    const ty = useSharedValue(0);
    const locked = useSharedValue(false);
    const visiblePhotoRef = useRef<string | null>(card.photos[0] ?? card.image_url);

    const complete = useCallback(
      (direction: SwipeDirection) => {
        Haptics.impactAsync(
          direction === 'right'
            ? Haptics.ImpactFeedbackStyle.Medium
            : Haptics.ImpactFeedbackStyle.Light,
        );
        onSwiped(card, direction, visiblePhotoRef.current);
      },
      [card, onSwiped],
    );

    // Runs entirely on the UI thread so the lock check-and-set is serialized
    // with the gesture's onEnd — a button press racing a fling can no longer
    // cancel the gesture animation and record the wrong direction.
    const flyOut = useCallback(
      (direction: SwipeDirection) => {
        runOnUI(() => {
          'worklet';
          if (locked.value) return;
          locked.value = true;
          ty.value = withTiming(ty.value + 30, { duration: 260 });
          tx.value = withTiming(
            direction === 'right' ? FLY_OUT_X : -FLY_OUT_X,
            { duration: 260 },
            (finished) => {
              if (finished) {
                runOnJS(complete)(direction);
              } else {
                // Animation cancelled: release the lock so the card stays usable.
                locked.value = false;
                tx.value = withSpring(0, { damping: 16 });
                ty.value = withSpring(0, { damping: 16 });
              }
            },
          );
        })();
      },
      [complete, locked, tx, ty],
    );

    useImperativeHandle(ref, () => ({ fly: flyOut }), [flyOut]);

    const pan = Gesture.Pan()
      .enabled(isTop)
      .activeOffsetX([-12, 12]) // let vertical scroll / taps through
      .onChange((e) => {
        'worklet';
        if (locked.value) return;
        tx.value = e.translationX;
        ty.value = e.translationY * 0.4;
      })
      .onEnd((e) => {
        'worklet';
        if (locked.value) return;
        const goRight = tx.value > SWIPE_THRESHOLD || e.velocityX > FLING_VELOCITY;
        const goLeft = tx.value < -SWIPE_THRESHOLD || e.velocityX < -FLING_VELOCITY;
        if (goRight || goLeft) {
          locked.value = true;
          const direction: SwipeDirection = goRight ? 'right' : 'left';
          tx.value = withTiming(
            goRight ? FLY_OUT_X : -FLY_OUT_X,
            { duration: 220 },
            (finished) => {
              if (finished) {
                runOnJS(complete)(direction);
              } else {
                locked.value = false;
                tx.value = withSpring(0, { damping: 16 });
                ty.value = withSpring(0, { damping: 16 });
              }
            },
          );
        } else {
          tx.value = withSpring(0, { damping: 16 });
          ty.value = withSpring(0, { damping: 16 });
        }
      });

    const cardStyle = useAnimatedStyle(() => {
      const rotate = interpolate(
        tx.value,
        [-SCREEN_W, 0, SCREEN_W],
        [-12, 0, 12],
        Extrapolation.CLAMP,
      );
      // Cards behind the top one sit slightly scaled/lowered, easing up as
      // the top card moves away.
      const progress = Math.min(Math.abs(tx.value) / SCREEN_W, 1);
      const restingScale = 1 - stackIndex * 0.04;
      const scale = isTop ? 1 : restingScale + progress * 0.04;
      const restingDrop = stackIndex * 12;
      const drop = isTop ? 0 : restingDrop - progress * 12;

      return {
        transform: [
          { translateX: tx.value },
          { translateY: ty.value + drop },
          { rotate: `${rotate}deg` },
          { scale },
        ],
      };
    });

    const likeStyle = useAnimatedStyle(() => ({
      opacity: interpolate(tx.value, [0, SWIPE_THRESHOLD], [0, 1], Extrapolation.CLAMP),
    }));
    const nopeStyle = useAnimatedStyle(() => ({
      opacity: interpolate(tx.value, [-SWIPE_THRESHOLD, 0], [1, 0], Extrapolation.CLAMP),
    }));

    return (
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.card, cardStyle, { zIndex: 10 - stackIndex }]}>
          <RestaurantCard
            card={card}
            onPress={() => onPressDetail(card)}
            onVisiblePhotoChange={(url) => {
              visiblePhotoRef.current = url;
            }}
          />
          <Animated.Text style={[styles.stamp, styles.like, likeStyle]}>MUNCH</Animated.Text>
          <Animated.Text style={[styles.stamp, styles.nope, nopeStyle]}>PASS</Animated.Text>
        </Animated.View>
      </GestureDetector>
    );
  },
);
SwipeCard.displayName = 'SwipeCard';

interface SwipeDeckProps {
  cards: DeckCard[];
  onSwipe: (card: DeckCard, direction: SwipeDirection, visiblePhotoUrl: string | null) => void;
  onPressDetail: (card: DeckCard) => void;
}

export const SwipeDeck = forwardRef<SwipeDeckHandle, SwipeDeckProps>(
  ({ cards, onSwipe, onPressDetail }, ref) => {
    const topCardRef = useRef<SwipeCardHandle>(null);

    useImperativeHandle(
      ref,
      () => ({
        swipeTop: (direction) => topCardRef.current?.fly(direction),
      }),
      [],
    );

    const visible = cards.slice(0, 3);

    return (
      <View style={styles.deck}>
        {visible
          .map((card, i) => (
            <SwipeCard
              key={card.id}
              ref={i === 0 ? topCardRef : undefined}
              card={card}
              isTop={i === 0}
              stackIndex={i}
              onSwiped={onSwipe}
              onPressDetail={onPressDetail}
            />
          ))
          .reverse()}
      </View>
    );
  },
);
SwipeDeck.displayName = 'SwipeDeck';

const styles = StyleSheet.create({
  deck: { flex: 1 },
  card: { ...StyleSheet.absoluteFillObject },
  stamp: {
    position: 'absolute',
    top: 40,
    fontSize: 32,
    fontWeight: '900',
    letterSpacing: 2,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderWidth: 4,
    borderRadius: 8,
    overflow: 'hidden',
  },
  like: {
    left: 24,
    color: colors.success,
    borderColor: colors.success,
    transform: [{ rotate: '-12deg' }],
  },
  nope: {
    right: 24,
    color: colors.danger,
    borderColor: colors.danger,
    transform: [{ rotate: '12deg' }],
  },
});
