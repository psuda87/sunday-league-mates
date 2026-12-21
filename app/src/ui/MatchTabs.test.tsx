import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import MatchTabs from './MatchTabs';

it('loads panels only on first visit, preserving drafts on keyboard and pointer navigation', () => {
  const read = vi.fn();
  function Panel({ name }: { name: string }) {
    useEffect(() => { read(name); }, [name]);
    return <input aria-label={name}/>;
  }
  const panels = ['players', 'teams', 'finance', 'ratings'].map(name => <Panel key={name} name={name}/>);
  const view = render(<MatchTabs withInfo={false} panels={panels}/>);
  expect(read.mock.calls).toEqual([['players']]);
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Uczestnicy' }), { key: 'End' });
  fireEvent.change(screen.getByLabelText('ratings'), { target: { value: '8' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Rozliczenie' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Oceny' }));
  expect(screen.getByLabelText('ratings')).toHaveValue('8');
  expect(read.mock.calls).toEqual([['players'], ['ratings'], ['finance']]);
  view.rerender(<MatchTabs withInfo={false} panels={panels.slice(0, 3)}/>);
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Uczestnicy');
  expect(screen.queryByLabelText('ratings')).toBeNull();
});
