import { describe, expect, it } from 'vitest';
import {
  displayUrl,
  extractSearch,
  getDomain,
  isExcludedDomain,
  isValidTrackableUrl,
  normalizeDomainInput,
  normalizeUrl,
  stripHash,
} from '../src/lib/url';

describe('url helpers', () => {
  it('accepts only http(s) URLs', () => {
    expect(isValidTrackableUrl('https://example.com/a')).toBe(true);
    expect(isValidTrackableUrl('http://example.com')).toBe(true);
    expect(isValidTrackableUrl('chrome://extensions')).toBe(false);
    expect(isValidTrackableUrl('edge://settings')).toBe(false);
    expect(isValidTrackableUrl('file:///C:/secret.txt')).toBe(false);
    expect(isValidTrackableUrl('chrome-extension://abc/explorer.html')).toBe(false);
    expect(isValidTrackableUrl('javascript:alert(1)')).toBe(false);
    expect(isValidTrackableUrl('not a url')).toBe(false);
  });

  it('extracts a domain and strips www', () => {
    expect(getDomain('https://www.GitHub.com/pallets/flask')).toBe('github.com');
    expect(getDomain('https://docs.python.org/3/')).toBe('docs.python.org');
    expect(getDomain('broken')).toBe('');
  });

  it('normalizes URLs for dedupe', () => {
    expect(normalizeUrl('https://Example.com/path/?utm_source=x&b=2&a=1#section')).toBe(
      'https://example.com/path?a=1&b=2',
    );
    expect(normalizeUrl('https://example.com/')).toBe('https://example.com');
    expect(normalizeUrl('https://example.com/a/')).toBe(normalizeUrl('https://example.com/a'));
    expect(normalizeUrl('https://example.com/a?fbclid=abc')).toBe('https://example.com/a');
  });

  it('stripHash removes only the fragment', () => {
    expect(stripHash('https://example.com/a?b=1#frag')).toBe('https://example.com/a?b=1');
  });

  it('extracts search queries from common engines', () => {
    expect(extractSearch('https://www.google.com/search?q=python+reddit+tutorial&hl=en')).toEqual({
      engine: 'Google',
      query: 'python reddit tutorial',
    });
    expect(extractSearch('https://duckduckgo.com/?q=password+manager')).toEqual({
      engine: 'DuckDuckGo',
      query: 'password manager',
    });
    expect(extractSearch('https://www.bing.com/search?q=flutter+state')).toEqual({
      engine: 'Bing',
      query: 'flutter state',
    });
    expect(extractSearch('https://www.youtube.com/results?search_query=rust+async')).toEqual({
      engine: 'YouTube',
      query: 'rust async',
    });
    expect(extractSearch('https://www.google.com/')).toBeNull();
    expect(extractSearch('https://github.com/pallets/flask')).toBeNull();
  });

  it('validates and normalizes excluded domain input', () => {
    expect(normalizeDomainInput('https://www.Example.com/path?x=1')).toBe('example.com');
    expect(normalizeDomainInput('sub.example.com:8080')).toBe('sub.example.com');
    expect(normalizeDomainInput('not a domain')).toBeNull();
    expect(normalizeDomainInput('')).toBeNull();
    expect(normalizeDomainInput('localhost')).toBeNull();
  });

  it('matches excluded domains and subdomains', () => {
    const excluded = ['example.com', 'bank.co.uk'];
    expect(isExcludedDomain('example.com', excluded)).toBe(true);
    expect(isExcludedDomain('mail.example.com', excluded)).toBe(true);
    expect(isExcludedDomain('bank.co.uk', excluded)).toBe(true);
    expect(isExcludedDomain('notexample.com', excluded)).toBe(false);
    expect(isExcludedDomain('example.org', excluded)).toBe(false);
  });

  it('displays compact URLs', () => {
    expect(displayUrl('https://www.example.com/docs/page?x=1', 60)).toBe('example.com/docs/page?x=1');
  });
});
