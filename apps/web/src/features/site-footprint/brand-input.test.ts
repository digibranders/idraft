import { describe, expect, it } from 'vitest';

import { checkBrand, domainOf } from './brand-input';

const CONTEXT = {
  ownSite: 'eventussecurity.com',
  domains: ['eventussecurity.com', 'cleanstart.com'],
  added: 1,
  limit: 5,
};

describe('the domain of a brand', () => {
  it('cuts what was typed to its domain', () => {
    expect(domainOf('https://www.Example.org/path?q=1#top')).toBe('example.org');
    expect(domainOf('  WWW.Example.org. ')).toBe('example.org');
    expect(domainOf('example.org:8080/x')).toBe('example.org');
    expect(domainOf('blog.example.co.uk')).toBe('blog.example.co.uk');
  });

  it('refuses what is not a host name', () => {
    for (const bad of ['', 'localhost', 'not a domain', 'a..b.com', '-a.com', 'a.c', '1.2.3.4', 'https://']) {
      expect(domainOf(bad)).toBeNull();
    }
  });
});

describe('checking a brand to add', () => {
  it('accepts a new domain', () => {
    expect(checkBrand('https://www.newsite.io/about', CONTEXT)).toEqual({ ok: true, domain: 'newsite.io' });
  });

  it('refuses an empty field, an invalid domain, the own site, a duplicate and a sixth brand', () => {
    expect(checkBrand('  ', CONTEXT)).toEqual({ ok: false, problem: 'empty' });
    expect(checkBrand('nope', CONTEXT)).toEqual({ ok: false, problem: 'invalid' });
    expect(checkBrand('www.eventussecurity.com', CONTEXT)).toEqual({ ok: false, problem: 'own' });
    expect(checkBrand('Cleanstart.com', CONTEXT)).toEqual({ ok: false, problem: 'duplicate' });
    expect(checkBrand('newsite.io', { ...CONTEXT, added: 5 })).toEqual({ ok: false, problem: 'limit' });
  });
});
