import { describe, expect, it } from 'vitest';

import { newsroomRunMessage } from './newsroom-message';

describe('newsroomRunMessage', () => {
  it('says "No posts found" when the newsroom had no posts', () => {
    expect(newsroomRunMessage(true, { added: 0, emptyNewsrooms: 1, errors: [] })).toBe('No posts found');
  });

  it('adds why, when the read knows', () => {
    expect(newsroomRunMessage(true, { emptyNewsrooms: 1, emptyNotes: ['the page had 12 links: 12 to other sites, 0 navigation, listing pages or files'] })).toBe(
      'No posts found. Why: the page had 12 links: 12 to other sites, 0 navigation, listing pages or files.',
    );
  });

  it('tells "no new posts" apart from "no posts"', () => {
    expect(newsroomRunMessage(true, { added: 0, emptyNewsrooms: 0 })).toBe('No new posts');
  });

  it('adds a note to "no new posts" when the read left one', () => {
    expect(newsroomRunMessage(true, { added: 0, notes: ['found 4 posts, 4 without a readable date'] })).toBe(
      'No new posts. Note: found 4 posts, 4 without a readable date.',
    );
  });

  it('counts new posts', () => {
    expect(newsroomRunMessage(true, { added: 1 })).toBe('1 new post in the Sources Feed');
    expect(newsroomRunMessage(true, { added: 4 })).toBe('4 new posts in the Sources Feed');
  });

  it('shows errors and failures', () => {
    expect(newsroomRunMessage(true, { added: 0, errors: ['Query "x": Jina Reader request failed: 451'] })).toBe(
      'Error: Query "x": Jina Reader request failed: 451',
    );
    expect(newsroomRunMessage(false, { error: 'Company not found' })).toBe('Company not found');
  });
});
