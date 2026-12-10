'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@tawla/ui';
import { useTranslations } from 'next-intl';
import { OrderBoard } from './order-board';
import { OrderHistory } from './order-history';

export interface OrdersScreenProps {
  venueId: string;
  venueName: string;
  permissions: { settings: boolean; history: boolean; export: boolean };
  features: { ordering: boolean; csvExport: boolean };
}

export function OrdersScreen(props: OrdersScreenProps) {
  const t = useTranslations('dashboard.orders');
  if (!props.permissions.history) return <OrderBoard {...props} />;
  return (
    <Tabs defaultValue="board" className="space-y-4">
      <TabsList>
        <TabsTrigger value="board">{t('board')}</TabsTrigger>
        <TabsTrigger value="history">{t('history')}</TabsTrigger>
      </TabsList>
      {/* Kept mounted so the live stream and the new-order alerts keep running on the History tab. */}
      <TabsContent value="board" forceMount className="data-[state=inactive]:hidden">
        <OrderBoard {...props} />
      </TabsContent>
      <TabsContent value="history">
        <OrderHistory {...props} />
      </TabsContent>
    </Tabs>
  );
}
