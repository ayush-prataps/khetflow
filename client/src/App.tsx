import { Route, Routes } from 'react-router';
import { Shell } from './components/Shell.tsx';
import { ButtonLink, Empty, Loaded } from './components/ui.tsx';
import { useUser } from './lib/hooks.ts';
import { BillPage, BillsPage } from './pages/BillsPage.tsx';
import { BusinessPage } from './pages/BusinessPage.tsx';
import { CalendarPage } from './pages/CalendarPage.tsx';
import { DieselPage } from './pages/DieselPage.tsx';
import { FarmerApp } from './pages/FarmerApp.tsx';
import { FarmerPage } from './pages/FarmerPage.tsx';
import { FarmersPage } from './pages/FarmersPage.tsx';
import { FreePage } from './pages/FreePage.tsx';
import { GroupBookingPage } from './pages/GroupBookingPage.tsx';
import { JobPage } from './pages/JobPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { MachinesPage } from './pages/MachinesPage.tsx';
import { MechanicApp } from './pages/MechanicApp.tsx';
import { MessagesPage } from './pages/MessagesPage.tsx';
import { NewBookingPage } from './pages/NewBookingPage.tsx';
import { OperatorApp } from './pages/OperatorApp.tsx';
import { RequestsPage } from './pages/RequestsPage.tsx';
import { StaffPage } from './pages/StaffPage.tsx';
import { TodayPage } from './pages/TodayPage.tsx';
import { ToolsPage } from './pages/ToolsPage.tsx';

/** What is free is open to everyone. Everything else needs a login, and each role has its own app. */
export const App = () => (
  <Routes>
    <Route path="/free" element={<FreePage />} />
    <Route path="*" element={<OwnApp />} />
  </Routes>
);

function OwnApp() {
  const user = useUser();
  return (
    <Loaded query={user}>
      {(me) => {
        if (!me) return <LoginPage />;
        if (me.role === 'OPERATOR') return <OperatorApp user={me} />;
        if (me.role === 'MECHANIC') return <MechanicApp user={me} />;
        if (me.role === 'FARMER') return <FarmerApp user={me} />;
        return (
          <Routes>
            <Route element={<Shell user={me} />}>
              <Route index element={<TodayPage />} />
              <Route path="requests" element={<RequestsPage />} />
              <Route path="book" element={<NewBookingPage />} />
              <Route path="book/group" element={<GroupBookingPage />} />
              <Route path="calendar" element={<CalendarPage />} />
              <Route path="tools" element={<ToolsPage />} />
              <Route path="jobs/:id" element={<JobPage />} />
              <Route path="bills" element={<BillsPage />} />
              <Route path="bills/:id" element={<BillPage />} />
              <Route path="diesel" element={<DieselPage />} />
              <Route path="farmers" element={<FarmersPage />} />
              <Route path="farmers/:id" element={<FarmerPage />} />
              <Route path="machines" element={<MachinesPage isOwner={me.role === 'OWNER'} />} />
              <Route path="messages" element={<MessagesPage />} />
              {me.role === 'OWNER' && <Route path="business" element={<BusinessPage />} />}
              {me.role === 'OWNER' && <Route path="staff" element={<StaffPage />} />}
              <Route
                path="*"
                element={
                  <Empty title="This page does not exist.">
                    <ButtonLink to="/" look="quiet">
                      Go to Today
                    </ButtonLink>
                  </Empty>
                }
              />
            </Route>
          </Routes>
        );
      }}
    </Loaded>
  );
}
