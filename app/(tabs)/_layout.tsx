import { MaterialIcons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Tabs } from 'expo-router';
import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { useTranslation } from '@/i18n';

type CustomTabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

const TAB_ICONS: Record<string, keyof typeof MaterialIcons.glyphMap> = {
  index: 'dashboard',
  monitoring: 'timeline',
  manual: 'tune',
};

function CustomTabBar({ state, descriptors, emitter, navigateToTab }: CustomTabBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.tabBarContainer,
        {
          bottom: Math.max(insets.bottom, 16),
          marginHorizontal: 16,
        },
      ]}
    >
      <BlurView intensity={80} tint="light" style={StyleSheet.absoluteFill} />
      <View style={styles.tabBarContent}>
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const label =
            typeof options.tabBarLabel === 'string'
              ? options.tabBarLabel
              : options.title !== undefined
                ? options.title
                : route.name;

          const isFocused = state.index === index;

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });

            if (!isFocused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          const iconName = TAB_ICONS[route.name] ?? 'circle';

          if (isFocused) {
            return (
              <TouchableOpacity
                key={route.key}
                accessibilityRole="button"
                accessibilityState={{ selected: true }}
                onPress={onPress}
                style={styles.activeTabContainer}
                activeOpacity={0.9}
              >
                <LinearGradient
                  colors={['#206223', '#3a7b3a']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.activeGradient}
                >
                  <MaterialIcons name={iconName} size={24} color="#ffffff" />
                  <ThemedText style={styles.activeTabText}>{label}</ThemedText>
                </LinearGradient>
              </TouchableOpacity>
            );
          }

          return (
            <TouchableOpacity
              key={route.key}
              accessibilityRole="button"
              accessibilityState={{ selected: false }}
              onPress={onPress}
              style={styles.inactiveTabContainer}
              activeOpacity={0.7}
            >
              <MaterialIcons name={iconName} size={24} color="#707a6c" />
              <ThemedText style={styles.inactiveTabText}>{label}</ThemedText>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export default function TabLayout() {
  const { strings } = useTranslation();

  return (
    <Tabs
      tabBar={(props) => <CustomTabBar {...props} />}
      screenOptions={{
        headerShown: false,
      }}
    >
      <Tabs.Screen name="index" options={{ title: strings.tabs.dashboard }} />
      <Tabs.Screen name="monitoring" options={{ title: strings.tabs.monitoring }} />
      <Tabs.Screen name="manual" options={{ title: strings.tabs.manual }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBarContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 50,
    borderRadius: 40,
    backgroundColor: 'rgba(255, 255, 255, 0.75)',
    shadowColor: '#171d14',
    shadowOffset: { width: 0, height: -12 },
    shadowOpacity: 0.06,
    shadowRadius: 32,
    elevation: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  tabBarContent: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  activeTabContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ scale: 1.06 }],
  },
  activeGradient: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  activeTabText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: 4,
    fontFamily: 'Inter_600SemiBold',
  },
  inactiveTabContainer: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  inactiveTabText: {
    color: '#707a6c',
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: 4,
    fontFamily: 'Inter_600SemiBold',
  },
});
