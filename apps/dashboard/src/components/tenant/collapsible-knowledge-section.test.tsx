import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { CollapsibleKnowledgeSection } from './collapsible-knowledge-section';

describe('CollapsibleKnowledgeSection', () => {
  beforeEach(() => window.localStorage.clear());

  it('hides and restores content with accessible state', async () => {
    const user = userEvent.setup();
    render(<CollapsibleKnowledgeSection sectionId="test-panel" title="Test panel"><p>Panel content</p></CollapsibleKnowledgeSection>);
    const collapse = screen.getByRole('button', { name: 'Collapse Test panel' });
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Panel content')).toBeInTheDocument();

    await user.click(collapse);
    expect(screen.queryByText('Panel content')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand Test panel' })).toHaveAttribute('aria-expanded', 'false');
    expect(window.localStorage.getItem('knowledge-center:test-panel:open')).toBe('false');
  });

  it('restores a saved collapsed preference', () => {
    window.localStorage.setItem('knowledge-center:test-panel:open', 'false');
    render(<CollapsibleKnowledgeSection sectionId="test-panel" title="Test panel"><p>Panel content</p></CollapsibleKnowledgeSection>);
    expect(screen.queryByText('Panel content')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand Test panel' })).toBeInTheDocument();
  });
});
