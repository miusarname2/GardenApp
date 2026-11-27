import { MaterialIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { WidgetItem } from '@/contexts/widget-preferences-context';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useTranslation } from '@/i18n';

export interface WidgetBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface WidgetCenter {
  x: number;
  y: number;
}

interface DragReorderResult {
  layoutDeltaX: number;
  layoutDeltaY: number;
}

interface EditableWidgetProps {
  widget: WidgetItem;
  positionVersion?: number;
  style?: StyleProp<ViewStyle>;
  onPosition: (id: string, bounds: WidgetBounds) => void;
  onLongPress: (widget: WidgetItem) => void;
  onDrag: (id: string, x: number, y: number) => DragReorderResult | null;
  onDragEnd: () => void;
  children: React.ReactNode;
}

const LONG_PRESS_DELAY = 250;
const DRAG_THRESHOLD = 10;

interface GestureRuntimeState {
  dragOffsetValue: { x: number; y: number };
  dragBaseline: { x: number; y: number };
  dragCenter: WidgetCenter;
  dragOffsetAnchor: { x: number; y: number };
  bounds: WidgetBounds | null;
  isDraggingRef: boolean;
  floatAnimation: Animated.CompositeAnimation | null;
  longPressTimer: ReturnType<typeof setTimeout> | null;
  touchStartedAt: number | null;
  touchEligible: boolean;
  longPressReady: boolean;
  dragStarted: boolean;
  callbacks: {
    onPosition: (id: string, bounds: WidgetBounds) => void;
    onLongPress: (widget: WidgetItem) => void;
    onDrag: (id: string, x: number, y: number) => DragReorderResult | null;
    onDragEnd: () => void;
    id: string;
    widget: WidgetItem;
  };
}

const gestureRuntimeMap = new WeakMap<object, GestureRuntimeState>();

function getGestureRuntime(
  token: object,
  initialCallbacks: GestureRuntimeState['callbacks'],
): GestureRuntimeState {
  let state = gestureRuntimeMap.get(token);
  if (!state) {
    state = {
      dragOffsetValue: { x: 0, y: 0 },
      dragBaseline: { x: 0, y: 0 },
      dragCenter: { x: 0, y: 0 },
      dragOffsetAnchor: { x: 0, y: 0 },
      bounds: null,
      isDraggingRef: false,
      floatAnimation: null,
      longPressTimer: null,
      touchStartedAt: null,
      touchEligible: false,
      longPressReady: false,
      dragStarted: false,
      callbacks: initialCallbacks,
    };
    gestureRuntimeMap.set(token, state);
  }
  return state;
}

export function EditableWidget({
  widget,
  positionVersion = 0,
  style,
  onPosition,
  onLongPress,
  onDrag,
  onDragEnd,
  children,
}: EditableWidgetProps) {
  const { strings } = useTranslation();
  const reduceMotion = useReducedMotion();

  const widgetRef = useRef<ComponentRef<typeof View>>(null);
  const [instanceToken] = useState(() => ({}));
  const [dragOffset] = useState(() => new Animated.ValueXY());
  const [floatOffset] = useState(() => new Animated.Value(0));
  const [scale] = useState(() => new Animated.Value(1));
  const [translateY] = useState(() => Animated.add(dragOffset.y, floatOffset));
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    const state = getGestureRuntime(instanceToken, {
      onPosition,
      onLongPress,
      onDrag,
      onDragEnd,
      id: widget.id,
      widget,
    });
    state.callbacks = { onPosition, onLongPress, onDrag, onDragEnd, id: widget.id, widget };
  }, [instanceToken, onPosition, onLongPress, onDrag, onDragEnd, widget]);

  const clearLongPressTimer = useCallback(() => {
    const state = gestureRuntimeMap.get(instanceToken);
    if (state?.longPressTimer) clearTimeout(state.longPressTimer);
    if (state) state.longPressTimer = null;
  }, [instanceToken]);

  const reportPosition = useCallback(
    (animateLayout = true) => {
      widgetRef.current?.measureInWindow((x, y, width, height) => {
        const state = gestureRuntimeMap.get(instanceToken);
        if (!state) return;
        const previous = state.bounds;
        state.bounds = { x, y, width, height };
        state.callbacks.onPosition(state.callbacks.id, { x, y, width, height });

        if (animateLayout && !reduceMotion && previous && !state.isDraggingRef) {
          const deltaX = previous.x - x;
          const deltaY = previous.y - y;
          if (Math.abs(deltaX) > 1 || Math.abs(deltaY) > 1) {
            dragOffset.setValue({ x: deltaX, y: deltaY });
            Animated.spring(dragOffset, {
              toValue: { x: 0, y: 0 },
              damping: 19,
              stiffness: 190,
              mass: 0.8,
              useNativeDriver: true,
            }).start();
          }
        }
      });
    },
    [dragOffset, instanceToken, reduceMotion],
  );

  const [panResponder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_, gesture) => {
        const state = gestureRuntimeMap.get(instanceToken);
        if (!state) return false;
        const moved = Math.abs(gesture.dx) > DRAG_THRESHOLD || Math.abs(gesture.dy) > DRAG_THRESHOLD;
        if (!moved) return false;
        if (state.longPressReady) {
          state.dragStarted = true;
          return true;
        }
        if (state.longPressTimer) clearTimeout(state.longPressTimer);
        state.longPressTimer = null;
        state.touchEligible = false;
        return false;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const state = gestureRuntimeMap.get(instanceToken);
        if (!state) return;
        state.dragBaseline = { x: 0, y: 0 };
        state.dragOffsetValue = { x: 0, y: 0 };
        state.dragOffsetAnchor = { x: 0, y: 0 };
        state.isDraggingRef = true;
        state.floatAnimation?.stop();
        floatOffset.setValue(0);
        if (state.bounds) {
          state.dragCenter = {
            x: state.bounds.x + state.bounds.width / 2,
            y: state.bounds.y + state.bounds.height / 2,
          };
        }
        setIsDragging(true);
        Animated.spring(scale, { toValue: 1.035, useNativeDriver: true, speed: 24 }).start();
      },
      onPanResponderMove: (_, gesture) => {
        const state = gestureRuntimeMap.get(instanceToken);
        if (!state) return;
        const reorder = state.callbacks.onDrag(
          state.callbacks.id,
          state.dragCenter.x + gesture.dx - state.dragBaseline.x,
          state.dragCenter.y + gesture.dy - state.dragBaseline.y,
        );
        if (reorder) {
          state.dragOffsetValue = {
            x:
              state.dragOffsetAnchor.x +
              gesture.dx -
              state.dragBaseline.x -
              reorder.layoutDeltaX,
            y:
              state.dragOffsetAnchor.y +
              gesture.dy -
              state.dragBaseline.y -
              reorder.layoutDeltaY,
          };
          state.dragOffsetAnchor = state.dragOffsetValue;
          dragOffset.setValue(state.dragOffsetValue);
          state.dragCenter = {
            x: state.dragCenter.x + gesture.dx - state.dragBaseline.x,
            y: state.dragCenter.y + gesture.dy - state.dragBaseline.y,
          };
          state.dragBaseline = { x: gesture.dx, y: gesture.dy };
        } else {
          state.dragOffsetValue = {
            x: state.dragOffsetAnchor.x + gesture.dx - state.dragBaseline.x,
            y: state.dragOffsetAnchor.y + gesture.dy - state.dragBaseline.y,
          };
          dragOffset.setValue(state.dragOffsetValue);
        }
      },
      onPanResponderRelease: () => {
        const state = gestureRuntimeMap.get(instanceToken);
        if (!state) return;
        state.isDraggingRef = false;
        setIsDragging(false);
        state.dragOffsetValue = { x: 0, y: 0 };
        state.dragOffsetAnchor = { x: 0, y: 0 };
        Animated.parallel([
          Animated.spring(dragOffset, {
            toValue: { x: 0, y: 0 },
            damping: 15,
            stiffness: 170,
            mass: 0.8,
            useNativeDriver: true,
          }),
          Animated.spring(scale, {
            toValue: 1,
            damping: 13,
            stiffness: 220,
            useNativeDriver: true,
          }),
        ]).start(() => state.floatAnimation?.start());
        state.callbacks.onDragEnd();
      },
      onPanResponderTerminate: () => {
        const state = gestureRuntimeMap.get(instanceToken);
        if (!state) return;
        state.isDraggingRef = false;
        setIsDragging(false);
        state.dragOffsetValue = { x: 0, y: 0 };
        state.dragOffsetAnchor = { x: 0, y: 0 };
        Animated.parallel([
          Animated.spring(dragOffset, {
            toValue: { x: 0, y: 0 },
            damping: 15,
            stiffness: 170,
            mass: 0.8,
            useNativeDriver: true,
          }),
          Animated.spring(scale, {
            toValue: 1,
            damping: 13,
            stiffness: 220,
            useNativeDriver: true,
          }),
        ]).start(() => state.floatAnimation?.start());
        state.callbacks.onDragEnd();
      },
    }),
  );

  useEffect(() => {
    const state = getGestureRuntime(instanceToken, {
      onPosition,
      onLongPress,
      onDrag,
      onDragEnd,
      id: widget.id,
      widget,
    });

    if (reduceMotion) {
      floatOffset.setValue(0);
      return () => {
        if (state.longPressTimer) clearTimeout(state.longPressTimer);
      };
    }

    const float = Animated.loop(
      Animated.sequence([
        Animated.timing(floatOffset, { toValue: -2.5, duration: 1700, useNativeDriver: true }),
        Animated.timing(floatOffset, { toValue: 0, duration: 1700, useNativeDriver: true }),
      ]),
    );
    state.floatAnimation = float;
    float.start();
    return () => {
      float.stop();
      state.floatAnimation = null;
      if (state.longPressTimer) clearTimeout(state.longPressTimer);
    };
  }, [floatOffset, instanceToken, onDrag, onDragEnd, onLongPress, onPosition, reduceMotion, widget]);

  useEffect(() => {
    reportPosition(false);
  }, [widget.size, positionVersion, reportPosition]);

  const handleTouchStart = () => {
    clearLongPressTimer();
    const state = gestureRuntimeMap.get(instanceToken);
    if (!state) return;
    state.touchStartedAt = Date.now();
    state.touchEligible = true;
    state.longPressReady = false;
    state.dragStarted = false;
    state.longPressTimer = setTimeout(() => {
      if (state.touchEligible) {
        state.longPressReady = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }
    }, LONG_PRESS_DELAY);
  };

  const handleTouchEnd = () => {
    clearLongPressTimer();
    const state = gestureRuntimeMap.get(instanceToken);
    if (!state) return;
    const heldLongEnough =
      state.touchStartedAt !== null && Date.now() - state.touchStartedAt >= LONG_PRESS_DELAY;
    if (state.touchEligible && (state.longPressReady || heldLongEnough) && !state.dragStarted) {
      if (!state.longPressReady) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }
      state.callbacks.onLongPress(state.callbacks.widget);
    }
    state.touchStartedAt = null;
    state.touchEligible = false;
    state.longPressReady = false;
    state.dragStarted = false;
  };

  const handleTouchCancel = () => {
    clearLongPressTimer();
    const state = gestureRuntimeMap.get(instanceToken);
    if (!state) return;
    state.touchStartedAt = null;
    state.touchEligible = false;
    state.longPressReady = false;
    state.dragStarted = false;
  };

  return (
    <Animated.View
      style={[
        style,
        styles.widget,
        isDragging && styles.draggingWidget,
        {
          transform: [
            { translateX: dragOffset.x },
            { translateY },
            { scale },
          ],
        },
      ]}
      {...panResponder.panHandlers}
    >
      <View
        ref={widgetRef}
        onLayout={() => reportPosition()}
        onTouchStartCapture={handleTouchStart}
        onTouchEndCapture={handleTouchEnd}
        onTouchCancelCapture={handleTouchCancel}
      >
        {children}
      </View>
      {isDragging && (
        <View pointerEvents="none" style={styles.dragHint}>
          <MaterialIcons name="open-with" size={16} color="#fff" />
          <ThemedText style={styles.dragHintText}>{strings.widgets.dropToPlace}</ThemedText>
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  widget: {
    zIndex: 1,
  },
  draggingWidget: {
    zIndex: 20,
    elevation: 18,
    shadowColor: '#171d14',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
  },
  dragHint: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: 'rgba(23, 29, 20, 0.78)',
  },
  dragHintText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
});
