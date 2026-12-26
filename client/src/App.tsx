import { Route, Routes } from 'react-router';
import { Shell } from './components/Shell.tsx';
import { ButtonLink, Empty, Loaded } from './components/ui.tsx';
import { useUser } from './lib/hooks.ts';
import { BillPage, BillsPage } from './pages/BillsPage.tsx';
import { BookingsPage } from './pages/BookingsPage.tsx';
import { DieselPage } from './pages/DieselPage.tsx';
import { FarmerPage } from './pages/FarmerPage.tsx';
import { FarmersPage } from './pages/FarmersPage.tsx';
import { GroupBookingPage } from './pages/GroupBookingPage.tsx';
import { JobPage } from './pages/JobPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { MachinesPage } from './pages/MachinesPage.tsx';
import { MessagesPage } from './pages/MessagesPage.tsx';
import { NewBookingPage } from './pages/NewBookingPage.tsx';
import { OperatorApp } from './pages/OperatorApp.tsx';
import { PlanChangePage } from './pages/PlanChangePage.tsx';
import { PlanPage } from './pages/PlanPage.tsx';
import { QueuePage } from './pages/QueuePage.tsx';
import { RequestsPage } from './pages/RequestsPage.tsx';
import { StaffHomePage } from './pages/StaffHomePage.tsx';
import { StaffPage } from './pages/StaffPage.tsx';
import { TodayPage } from './pages/TodayPage.tsx';

/** The booking order is open to everyone. Everything else needs a login. */
export const App = () => (
  <Routes>
    <Route path="/queue" element={<QueuePage />} />
    <Route path="*" element={<StaffApp />} />
  </Routes>
);

function StaffApp() {
  const user = useUser();
  return (
    <Loaded query={user}>
      {(me) => {
        if (!me) return <LoginPage />;
        if (me.role === 'OPERATOR') return <OperatorApp user={me} />;
        if (me.role === 'MECHANIC') return <StaffHomePage user={me} />;
        return (
          <Routes>
            <Route element={<Shell user={me} />}>
              <Route index element={<TodayPage />} />
              <Route path="requests" element={<RequestsPage />} />
              <Route path="bookings" element={<BookingsPage />} />
              <Route path="bookings/new" element={<NewBookingPage />} />
              <Route path="bookings/group" element={<GroupBookingPage />} />
              <Route path="plan" element={<PlanPage />} />
              <Route path="plan/change" element={<PlanChangePage />} />
              <Route path="jobs/:id" element={<JobPage />} />
              <Route path="bills" element={<BillsPage />} />
              <Route path="bills/:id" element={<BillPage />} />
              <Route path="diesel" element={<DieselPage />} />
              <Route path="farmers" element={<FarmersPage />} />
              <Route path="farmers/:id" element={<FarmerPage />} />
              <Route path="machines" element={<MachinesPage />} />
              <Route path="messages" element={<MessagesPage />} />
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
