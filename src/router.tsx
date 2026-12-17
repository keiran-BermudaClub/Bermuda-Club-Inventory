import { createBrowserRouter, Navigate } from "react-router";
import { AppShell } from "./components/AppShell";
import { AdminsOnly, ManagersOnly, RequireAuth } from "./components/AuthGate";
import { ManageHomePage } from "./pages/manage/ManageHomePage";
import { ManageLocationsPage } from "./pages/manage/ManageLocationsPage";
import { ManageCategoriesPage } from "./pages/manage/ManageCategoriesPage";
import { ManageVendorsPage } from "./pages/manage/ManageVendorsPage";
import { ManageItemsPage } from "./pages/manage/ManageItemsPage";
import { ItemEditorPage } from "./pages/manage/ItemEditorPage";
import { SpreadsheetsPage } from "./pages/manage/SpreadsheetsPage";
import { PeoplePage } from "./pages/manage/PeoplePage";
import { ItemPage } from "./pages/ItemPage";
import { LabelLinkPage } from "./pages/LabelLinkPage";
import { LocationPage } from "./pages/LocationPage";
import { LocationsPage } from "./pages/LocationsPage";
import { HomePage } from "./pages/HomePage";
import { StyleGuidePage } from "./pages/StyleGuidePage";
import { StatusPage } from "./pages/StatusPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { SignInPage } from "./pages/SignInPage";
import { AccountPage } from "./pages/AccountPage";
import { OrdersPage } from "./pages/orders/OrdersPage";
import { CountPage } from "./pages/orders/CountPage";
import { ReviewPage } from "./pages/orders/ReviewPage";
import { WeeklyItemsPage } from "./pages/orders/WeeklyItemsPage";

export const router = createBrowserRouter([
  // The only page you can see without signing in.
  { path: "/sign-in", element: <SignInPage /> },
  {
    path: "/",
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <HomePage /> },
      { path: "locations", element: <LocationsPage /> },
      { path: "locations/:id", element: <LocationPage /> },
      // Short link printed on each location's QR label.
      { path: "l/:code", element: <LabelLinkPage /> },
      {
        // Everyone can count. Orders carry prices, so they're for managers and admins.
        path: "orders",
        children: [
          { index: true, element: <OrdersPage /> },
          { path: "count", element: <CountPage /> },
          { path: "review", element: <ManagersOnly><ReviewPage /></ManagersOnly> },
          { path: "items", element: <ManagersOnly><WeeklyItemsPage /></ManagersOnly> },
        ],
      },
      // The old "Running low" tab, in case someone saved it.
      { path: "low-stock", element: <Navigate to="/orders" replace /> },
      {
        path: "manage",
        children: [
          { index: true, element: <ManagersOnly><ManageHomePage /></ManagersOnly> },
          { path: "locations", element: <AdminsOnly><ManageLocationsPage /></AdminsOnly> },
          { path: "categories", element: <AdminsOnly><ManageCategoriesPage /></AdminsOnly> },
          { path: "vendors", element: <ManagersOnly><ManageVendorsPage /></ManagersOnly> },
          { path: "items", element: <ManagersOnly><ManageItemsPage /></ManagersOnly> },
          { path: "items/new", element: <ManagersOnly><ItemEditorPage /></ManagersOnly> },
          { path: "items/:id/edit", element: <ManagersOnly><ItemEditorPage /></ManagersOnly> },
          { path: "spreadsheets", element: <ManagersOnly><SpreadsheetsPage /></ManagersOnly> },
          { path: "people", element: <AdminsOnly><PeoplePage /></AdminsOnly> },
        ],
      },
      // Everyone signed in can see an item and update its quantities.
      { path: "items/:id", element: <ItemPage /> },
      { path: "account", element: <AccountPage /> },
      { path: "style", element: <StyleGuidePage /> },
      { path: "status", element: <StatusPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
