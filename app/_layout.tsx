import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import 'react-native-reanimated';

import { AgentProvider } from '@/contexts/agent-context';
import { FarmProvider } from '@/contexts/farm-context';
import { SensorDataProvider } from '@/contexts/sensor-context';
import { SmartIrrProvider } from '@/contexts/smartirr-context';
import { WidgetPreferencesProvider } from '@/contexts/widget-preferences-context';
import { setupDatabase } from '@/db';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTranslation } from '@/i18n';
import { Inter_400Regular, Inter_600SemiBold, useFonts as useInter } from '@expo-google-fonts/inter';
import {
  Manrope_400Regular,
  Manrope_600SemiBold,
  Manrope_800ExtraBold,
  useFonts as useManrope,
} from '@expo-google-fonts/manrope';

export const unstable_settings = {
  anchor: '(tabs)',
};

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const { strings } = useTranslation();

  const [manropeLoaded] = useManrope({
    Manrope_400Regular,
    Manrope_600SemiBold,
    Manrope_800ExtraBold,
  });

  const [interLoaded] = useInter({
    Inter_400Regular,
    Inter_600SemiBold,
  });

  useEffect(() => {
    setupDatabase();
  }, []);

  useEffect(() => {
    if (manropeLoaded && interLoaded) {
      void SplashScreen.hideAsync();
    }
  }, [manropeLoaded, interLoaded]);

  if (!manropeLoaded || !interLoaded) {
    return null;
  }

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <WidgetPreferencesProvider>
        <FarmProvider>
          <SensorDataProvider>
            <SmartIrrProvider>
              <AgentProvider>
                <Stack>
                  <Stack.Screen name="(tabs)" options={{ headerShown: false, title: strings.appName }} />
                  <Stack.Screen name="settings" options={{ headerShown: false, title: strings.appName }} />
                  <Stack.Screen name="modal" options={{ presentation: 'modal', title: strings.appName }} />
                </Stack>
                <StatusBar style="auto" />
              </AgentProvider>
            </SmartIrrProvider>
          </SensorDataProvider>
        </FarmProvider>
      </WidgetPreferencesProvider>
    </ThemeProvider>
  );
}
