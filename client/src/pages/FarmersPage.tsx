import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { UserPlus } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { count, phoneNumber } from '@shared/format.ts';
import { FarmerForm } from '../components/FarmerForm.tsx';
import { VillageSelect } from '../components/FieldInputs.tsx';
import { Dialog, TextBox } from '../components/form.tsx';
import { GroupList, NewGroupButton } from '../components/Groups.tsx';
import { Tabs } from '../components/Tabs.tsx';
import { Button, Empty, Loaded, PageHeader, Pager } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useLookups } from '../lib/hooks.ts';
import type { FarmerList } from '../lib/types.ts';

const TABS = [
  { id: 'farmers', name: 'All farmers' },
  { id: 'groups', name: 'Groups' },
];

/** All farmers, or the groups some of them belong to. */
export function FarmersPage() {
  const [address, setAddress] = useSearchParams();
  const shown = address.get('show') === 'groups' ? 'groups' : 'farmers';
  const groups = useLookups().data?.groups;
  const tabs = (
    <Tabs
      label="Farmers or groups"
      tabs={TABS}
      value={shown}
      onChange={(id) => setAddress(id === 'groups' ? { show: id } : {}, { replace: true })}
    />
  );
  if (shown === 'farmers') return <AllFarmers tabs={tabs} />;
  return (
    <>
      <PageHeader title="Farmers" note={groups && count(groups.length, 'group')}>
        <NewGroupButton />
      </PageHeader>
      {tabs}
      <GroupList />
    </>
  );
}

function AllFarmers({ tabs }: { tabs: ReactNode }) {
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  // Kept in the address, so going back from a farmer returns to the same search.
  const [filters, setFilters] = useSearchParams();
  const search = filters.get('search') ?? '';
  const villageId = filters.get('villageId') ?? '';
  const page = Number(filters.get('page') ?? 1);
  const change = (next: Record<string, string>) => {
    const all = { search, villageId, page: '1', ...next };
    setFilters(
      Object.entries(all).filter(([, value]) => value && value !== '1'),
      { replace: true },
    );
  };
  const query = new URLSearchParams({
    search,
    page: String(page),
    ...(villageId && { villageId }),
  });
  const farmers = useQuery({
    queryKey: ['farmers', 'list', query.toString()],
    queryFn: () => api.get<FarmerList>(`/farmers?${query}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader title="Farmers" note={farmers.data && count(farmers.data.total, 'farmer')}>
        <Button onClick={() => setAdding(true)}>
          <UserPlus className="size-5" aria-hidden /> Add farmer
        </Button>
      </PageHeader>
      {tabs}
      <div className="mt-4 mb-4 grid gap-4 sm:grid-cols-[1fr_18rem]">
        <TextBox
          label="Find a farmer"
          type="search"
          placeholder="Name, village or phone number"
          value={search}
          onChange={(event) => change({ search: event.target.value })}
        />
        <VillageSelect
          empty="All villages"
          value={villageId}
          onChange={(value) => change({ villageId: value })}
        />
      </div>
      <Loaded query={farmers} rows={8}>
        {({ rows, total, pageSize }) =>
          rows.length ? (
            <>
              <ul className="border-line divide-line divide-y border-y">
                {rows.map((farmer) => (
                  <li key={farmer.id}>
                    <Link
                      to={`/farmers/${farmer.id}`}
                      className="hover:bg-shade grid gap-x-4 px-2 py-3 sm:grid-cols-[1.2fr_1fr_9rem_1.4fr] sm:items-center"
                    >
                      <span className="font-medium">{farmer.name}</span>
                      <span>{farmer.village}</span>
                      <span className="text-soft tabular-nums">{phoneNumber(farmer.phone)}</span>
                      <span className="text-soft">
                        {farmer.fields.length
                          ? farmer.fields.map((field) => `${field.area_acres}`).join(' + ') +
                            (farmer.fields.length === 1 && farmer.fields[0]!.area_acres === 1
                              ? ' acre'
                              : ' acres')
                          : 'No field saved'}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pager
                {...{ page, pageSize, total, onPage: (next) => change({ page: String(next) }) }}
              />
            </>
          ) : (
            <Empty title="No farmer matches.">
              Check the spelling, or add them as a new farmer.
            </Empty>
          )
        }
      </Loaded>
      {adding && (
        <Dialog title="Add farmer" onClose={() => setAdding(false)}>
          <FarmerForm onSaved={(id) => navigate(`/farmers/${id}`)} />
        </Dialog>
      )}
    </>
  );
}
