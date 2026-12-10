import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  Badge,
  Button,
  EmptyState,
  FormField,
  Input,
  MoneyInput,
  MoneyLocaleProvider,
  Pagination,
  StarRating,
  firstFieldErrors,
} from '../src/index';

function MoneyHarness({ initial, onCommit }: { initial: number | null; onCommit?: (v: number | null) => void }) {
  const [value, setValue] = React.useState<number | null>(initial);
  return (
    <>
      <MoneyInput aria-label="price" value={value} onValueChange={setValue} onCommit={onCommit} />
      <output data-testid="millimes">{value === null ? 'null' : String(value)}</output>
      <button type="button" onClick={() => setValue(12000)}>
        set
      </button>
    </>
  );
}

describe('MoneyInput', () => {
  it('shows millimes with the TND mask', () => {
    render(<MoneyHarness initial={4500} />);
    expect(screen.getByLabelText('price')).toHaveProperty('value', '4,500');
  });

  it('parses typed prices to integer millimes and normalises on blur', async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();
    render(<MoneyHarness initial={null} onCommit={onCommit} />);
    const input = screen.getByLabelText('price');
    await user.click(input);
    await user.keyboard('4,5');
    expect(screen.getByTestId('millimes').textContent).toBe('4500');
    await user.tab();
    expect(input).toHaveProperty('value', '4,500');
    expect(onCommit).toHaveBeenCalledWith(4500);
  });

  it('accepts a dot as separator and whole dinars', async () => {
    const user = userEvent.setup();
    render(<MoneyHarness initial={null} />);
    const input = screen.getByLabelText('price');
    await user.type(input, '12.25');
    expect(screen.getByTestId('millimes').textContent).toBe('12250');
    await user.clear(input);
    expect(screen.getByTestId('millimes').textContent).toBe('null');
    await user.type(input, '7');
    expect(screen.getByTestId('millimes').textContent).toBe('7000');
  });

  it('drops letters and never emits a non-integer', async () => {
    const user = userEvent.setup();
    render(<MoneyHarness initial={null} />);
    const input = screen.getByLabelText('price');
    await user.type(input, '3abc,2');
    expect(input).toHaveProperty('value', '3,2');
    const millimes = Number(screen.getByTestId('millimes').textContent);
    expect(Number.isInteger(millimes)).toBe(true);
    expect(millimes).toBe(3200);
  });

  it('follows external value changes when not focused', async () => {
    const user = userEvent.setup();
    render(<MoneyHarness initial={1000} />);
    await user.click(screen.getByText('set'));
    expect(screen.getByLabelText('price')).toHaveProperty('value', '12,000');
  });

  it('flags values above max as invalid and keeps the last valid amount', () => {
    const onValueChange = vi.fn();
    render(<MoneyInput aria-label="price" value={1000} onValueChange={onValueChange} max={5000} />);
    const input = screen.getByLabelText('price');
    fireEvent.change(input, { target: { value: '9,000' } });
    expect(onValueChange).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('shows the currency of the UI locale (DT, or د.ت in Arabic) unless a suffix is given', () => {
    const { container, rerender } = render(<MoneyInput aria-label="price" value={4500} onValueChange={() => {}} />);
    expect(container.textContent).toContain('DT');
    rerender(
      <MoneyLocaleProvider locale="ar">
        <MoneyInput aria-label="price" value={4500} onValueChange={() => {}} />
      </MoneyLocaleProvider>,
    );
    expect(container.textContent).toContain('د.ت');
    expect(container.textContent).not.toContain('DT');
    rerender(
      <MoneyLocaleProvider locale="ar">
        <MoneyInput aria-label="price" value={4500} onValueChange={() => {}} suffix={null} />
      </MoneyLocaleProvider>,
    );
    expect(container.textContent).toBe('');
  });
});

describe('FormField', () => {
  it('links label, hint and error to the control', () => {
    render(
      <FormField label="E-mail" hint="We never share it" error="Invalid e-mail" required>
        <Input name="email" />
      </FormField>,
    );
    const input = screen.getByLabelText(/E-mail/);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-required')).toBe('true');
    const describedBy = input.getAttribute('aria-describedby') ?? '';
    expect(describedBy.split(' ')).toHaveLength(2);
    expect(screen.getByRole('alert').textContent).toBe('Invalid e-mail');
  });

  it('firstFieldErrors keeps the first message of each field', () => {
    expect(firstFieldErrors({ name: ['too short', 'x'], email: undefined, phone: [] })).toEqual({
      name: 'too short',
    });
  });
});

describe('StarRating', () => {
  it('is an image with a label when read-only', () => {
    render(<StarRating value={4.3} label="4.3 out of 5" />);
    expect(screen.getByRole('img', { name: '4.3 out of 5' })).toBeTruthy();
  });

  it('is a radio group that changes with click and arrow keys', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<StarRating value={3} onChange={onChange} label="Rating" starLabel={(n) => `${n} stars`} />);
    expect(screen.getByRole('radio', { name: '3 stars' }).getAttribute('aria-checked')).toBe('true');
    await user.click(screen.getByRole('radio', { name: '5 stars' }));
    expect(onChange).toHaveBeenLastCalledWith(5);
    screen.getByRole('radio', { name: '3 stars' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith(4);
  });
});

describe('basics', () => {
  it('Button disables itself while loading', () => {
    render(<Button loading>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveProperty('disabled', true);
    expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('Badge sponsored variant and EmptyState render their content', () => {
    render(
      <>
        <Badge variant="sponsored">Sponsorisé</Badge>
        <EmptyState title="Nothing yet" description="Add your first item" />
      </>,
    );
    expect(screen.getByText('Sponsorisé').className).toContain('bg-sponsored');
    expect(screen.getByText('Nothing yet')).toBeTruthy();
  });

  it('Pagination disables unavailable directions', async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    render(
      <Pagination hasPrevious={false} hasNext onNext={onNext} previousLabel="Previous" nextLabel="Next" />,
    );
    expect(screen.getByRole('button', { name: 'Previous' })).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(onNext).toHaveBeenCalledOnce();
  });
});
