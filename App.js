import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';

import RoutineScreen from './src/screens/RoutineScreen';
import ScannerScreen from './src/screens/ScannerScreen';
import AssistantScreen from './src/screens/AssistantScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import OnboardingModal from './src/components/OnboardingModal';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { FONT } from './src/theme';

const ONBOARDING_KEY = '@skincycle_onboarding_seen';
const Tab = createBottomTabNavigator();

function AppNavigator() {
  const { colors, isDark } = useTheme();
  const [showOnboarding, setShowOnboarding] = useState(false);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(ONBOARDING_KEY)
      .then((seen) => {
        if (alive && seen !== 'true') setShowOnboarding(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const handleOnboardingDone = useCallback(() => {
    setShowOnboarding(false);
    AsyncStorage.setItem(ONBOARDING_KEY, 'true').catch(() => {});
  }, []);

  const navTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme : DefaultTheme).colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      notification: colors.accent,
    },
  };

  return (
    <NavigationContainer theme={navTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} backgroundColor={colors.background} />
      <Tab.Navigator
        screenOptions={({ route }) => ({
          sceneStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerStyle: {
            backgroundColor: colors.background,
            elevation: 0,
            shadowOpacity: 0,
            borderBottomWidth: 0,
          },
          headerTitleStyle: {
            fontFamily: FONT.bold,
            color: colors.text,
            fontSize: 22,
            letterSpacing: -0.3,
          },
          headerTintColor: colors.text,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.textSecondary,
          tabBarLabelStyle: { fontFamily: FONT.semibold, fontSize: 11 },
          tabBarStyle: {
            backgroundColor: colors.surface,
            borderTopWidth: 0,
            elevation: 8,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: -3 },
            shadowOpacity: 0.06,
            shadowRadius: 12,
            height: 64,
            paddingBottom: 8,
            paddingTop: 6,
          },
          tabBarIcon: ({ focused, color, size }) => {
            let iconName;
            if (route.name === 'Rutinlerim') {
              iconName = focused ? 'calendar' : 'calendar-outline';
            } else if (route.name === 'İçerik Tara') {
              iconName = focused ? 'scan' : 'scan-outline';
            } else if (route.name === 'Cilt Asistanı') {
              iconName = focused ? 'chatbubbles' : 'chatbubbles-outline';
            } else if (route.name === 'Profil') {
              iconName = focused ? 'person' : 'person-outline';
            }
            return <Ionicons name={iconName} size={size} color={color} />;
          },
        })}
      >
        <Tab.Screen name="Rutinlerim" component={RoutineScreen} />
        <Tab.Screen name="İçerik Tara" component={ScannerScreen} />
        <Tab.Screen name="Cilt Asistanı" component={AssistantScreen} />
        <Tab.Screen name="Profil" component={ProfileScreen} />
      </Tab.Navigator>
      <OnboardingModal visible={showOnboarding} onDone={handleOnboardingDone} />
    </NavigationContainer>
  );
}

export default function App() {
  // Font yüklenemese bile uygulama sistem fontuyla açılır (hata ekranı/kilitlenme yok)
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        {fontsLoaded || fontError ? <AppNavigator /> : <View style={{ flex: 1 }} />}
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
