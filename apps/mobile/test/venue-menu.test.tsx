import { fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import { MenuTab } from '@/components/venue/MenuTab';
import { i18n } from '@/lib/i18n';

import { menus } from './fixtures';

async function renderMenu(onItemPress = jest.fn()) {
  await render(
    <I18nextProvider i18n={i18n}>
      <MenuTab menus={menus} onItemPress={onItemPress} updatedText="Menu updated today" />
    </I18nextProvider>,
  );
  return onItemPress;
}

describe('venue menu', () => {
  it('lists sections and items with TND prices, "from" prices and sold-out state', async () => {
    await renderMenu();
    expect(screen.getByText('Coffees')).toBeTruthy();
    expect(screen.getAllByTestId('menu-item')).toHaveLength(3);
    expect(screen.getByText('2,500 DT')).toBeTruthy();
    expect(screen.getByText('From 3,000 DT')).toBeTruthy();
    expect(screen.getByText('Sold out')).toBeTruthy();
    expect(screen.getByText(/Menu updated today/)).toBeTruthy();
  });

  it('filters the menu with the search box and opens an item', async () => {
    const onPress = await renderMenu();
    await fireEvent.changeText(screen.getByTestId('menu-search'), 'pignons');
    expect(screen.getAllByTestId('menu-item')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('menu-item'));
    expect(onPress).toHaveBeenCalledWith(expect.objectContaining({ id: 'i2' }));
  });
});
