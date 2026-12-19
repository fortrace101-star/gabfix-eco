import { useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon';
import { cx } from '../../lib/format';
import type { Booking, Cleaner, Customer, PageId } from '../../types';
import { useGlobalSearch } from './useGlobalSearch';

export function GlobalSearch({
  bookings,
  customers,
  cleaners,
  onNavigate,
  onOpenRecord,
}: {
  bookings: Booking[];
  customers: Customer[];
  cleaners: Cleaner[];
  onNavigate: (page: PageId) => void;
  onOpenRecord?: (target: { page: PageId; id: string }) => void;
}) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!searchRef.current?.contains(event.target as Node)) setSearchOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const results = useGlobalSearch(bookings, customers, cleaners, query);

  // Keep the highlighted result in range when the list changes.
  useEffect(() => {
    if (results.length === 0) setActiveIndex(-1);
    else setActiveIndex((index) => (index >= 0 && index < results.length ? index : 0));
  }, [results]);

  const openResult = (item: (typeof results)[number]) => {
    if (item.id && onOpenRecord) onOpenRecord({ page: item.page, id: item.id });
    else onNavigate(item.page);
    setQuery('');
    setSearchOpen(false);
    setActiveIndex(-1);
  };

  return (
    <div className="global-search" ref={searchRef}>
      <Icon name="search" size={17} />
      <input
        ref={searchInputRef}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setSearchOpen(true);
        }}
        onFocus={() => setSearchOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            if (query) {
              setQuery('');
              setActiveIndex(-1);
            } else {
              setSearchOpen(false);
            }
            return;
          }
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setSearchOpen(true);
            setActiveIndex((index) => {
              if (results.length === 0) return -1;
              return index < 0 ? 0 : Math.min(index + 1, results.length - 1);
            });
            return;
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIndex((index) => (index <= 0 ? 0 : index - 1));
            return;
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            const item = activeIndex >= 0 ? results[activeIndex] : results[0];
            if (item) openResult(item);
            return;
          }
        }}
        role="combobox"
        aria-expanded={searchOpen && !!query.trim()}
        aria-controls="search-results"
        aria-activedescendant={
          searchOpen && activeIndex >= 0 && results[activeIndex] ? `search-result-${activeIndex}` : undefined
        }
        placeholder="Search bookings, customers, cleaners"
        aria-label="Search operations"
      />
      <kbd>{typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent) ? '⌘ K' : 'Ctrl K'}</kbd>
      {searchOpen && query.trim() ? (
        <div className="search-popover" id="search-results" role="listbox" aria-label="Search results">
          {results.length ? (
            <>
              <p className="popover-label">{results.length} results</p>
              {(['Bookings', 'Customers', 'Cleaners'] as const).map((group) => {
                const groupResults = results.filter((result) => result.group === group);
                if (!groupResults.length) return null;
                return (
                  <div key={group}>
                    <p className="search-group-label">{group}</p>
                    {groupResults.map((result) => {
                      const globalIndex = results.indexOf(result);
                      const isActive = globalIndex === activeIndex;
                      return (
                        <button
                          type="button"
                          role="option"
                          id={`search-result-${globalIndex}`}
                          aria-selected={isActive}
                          key={`${result.page}-${result.label}`}
                          className={cx('search-result', isActive && 'search-result-active')}
                          onMouseEnter={() => setActiveIndex(globalIndex)}
                          onClick={() => openResult(result)}
                        >
                          <span className="search-result-icon">
                            <Icon name={result.icon} size={16} />
                          </span>
                          <span>
                            <strong>{result.label}</strong>
                            <small>{result.meta}</small>
                          </span>
                          <Icon name="chevronRight" size={14} />
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </>
          ) : (
            <div className="search-empty">No matches for “{query.trim()}”. Try a booking ID, name or area.</div>
          )}
        </div>
      ) : null}
    </div>
  );
}