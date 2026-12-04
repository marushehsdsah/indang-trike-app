import React, { useMemo } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import WelcomeScreen from '../IndangGoAdmin/src/screens/WelcomeScreen';
import MainScreen from '../IndangGoAdmin/src/screens/MainScreen';
import ProfileScreen from '../IndangGoAdmin/src/screens/ProfileScreen';
import AccountApprovalScreen from '../IndangGoAdmin/src/screens/AccountApprovalScreen';
import DriverReviewScreen from '../IndangGoAdmin/src/screens/DriverReviewScreen';
import colors from '../IndangGoAdmin/src/theme/colors';
import { AdminSession } from '../IndangGoAdmin/src/session';
import { useApp } from '../context/AppContext';
import { API_BASE_URL } from '../services/api';

const Stack = createNativeStackNavigator();

// The admin interface (IndangGoAdmin) for a staff account (utils/roles.js,
// added only in the database) that logged in on the app's own login: its
// Welcome -> Main (+ Profile, Account Approval and Driver Review) stack, as in
// IndangGoAdmin/App.js after its Login. Its screens show this account and load
// their data from the API, and its Logout ends the app's session. A superadmin
// sees every TODA; an admin only their TODA's drivers (the API decides), and
// the screens name that TODA.
export default function AdminNavigator() {
  const { user, signOut, request, token } = useApp();
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Admin';
  // The username the admin logs in with (utils/username.js); staff do not log in with a number.
  const adminId = user?.username || '';
  const superadmin = user?.role === 'superadmin';
  // An admin's TODA ('' while none is assigned); none for a superadmin.
  const toda = superadmin ? null : user?.toda || '';
  const session = useMemo(() => ({
    admin: { name, adminId, role: superadmin ? 'Superadmin' : 'Admin', toda }, signOut,
    // 'dashboard' | 'accounts' | 'trips' | 'approvals' | 'drivers/<key>': GET /api/admin/<name>.
    load: (dataName) => request(`/admin/${dataName}`),
    // 'drivers/<key>/approve' (or decline, terminate, delete, unblock): POST /api/admin/<path>.
    act: (path, body = {}) => request(`/admin/${path}`, body),
    // 'drivers/<key>/documents/<kind>': an <Image> source for GET /api/admin/<path>,
    // which needs the session's token like every admin request.
    imageSource: (path) => (token ? { uri: `${API_BASE_URL}/api/admin/${path}`, headers: { Authorization: `Bearer ${token}` } } : null),
  }), [name, adminId, superadmin, toda, signOut, request, token]);
  return (
    <AdminSession.Provider value={session}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top', 'bottom']}>
        <StatusBar style="dark" />
        <Stack.Navigator
          initialRouteName="Welcome"
          screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}
        >
          <Stack.Screen name="Welcome" component={WelcomeScreen} />
          <Stack.Screen name="Main" component={MainScreen} />
          <Stack.Screen name="Profile" component={ProfileScreen} />
          <Stack.Screen name="AccountApproval" component={AccountApprovalScreen} />
          <Stack.Screen name="DriverReview" component={DriverReviewScreen} />
        </Stack.Navigator>
      </SafeAreaView>
    </AdminSession.Provider>
  );
}
