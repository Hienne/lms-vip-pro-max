import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { profileOrigin } from './profile-origin';

describe('profileOrigin', () => {
  const originOf = (state: unknown) => {
    history.replaceState(state, '');
    return profileOrigin(TestBed.inject(Router)).link.toString();
  };
  afterEach(() => history.replaceState(null, ''));

  it('is the report the link was on, filters and page included', () => {
    const from = '/reports/progress?teamId=7&view=learners&page=3';
    expect(originOf({ from })).toBe(from);
  });

  it('is the user page when the link was there', () => {
    history.replaceState({ from: '/admin/users/000004' }, '');
    const origin = profileOrigin(TestBed.inject(Router));
    expect(origin.link.toString()).toBe('/admin/users/000004');
    expect(origin.label).toBe('Về trang người dùng');
  });

  it.each([
    [null],
    [{ from: '/admin/users' }],
    [{ from: '/admin/users/1/edit' }],
    [{ from: 'https://example.com/reports' }],
    [{ from: '//example.com/reports' }],
    [{ from: '/reportsx' }],
    [{ from: 4 }],
  ])('falls back to the learner view for %j', (state) => {
    expect(originOf(state)).toBe('/reports/progress?view=learners');
  });
});
