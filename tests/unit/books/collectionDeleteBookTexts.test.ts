import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../../../src/app/i18n';
import { TRANSLATIONS } from '../../../src/app/i18n/languages';

afterEach(() => setLocale('en', TRANSLATIONS));

describe('the Russian of the books a collection delete deletes', () => {
  // Russian takes the form of 1 for 21, 31, 41 …, so that form names no single book.
  it.each([
    [1, '1 книга будет удалена вместе со всем прочитанным. PDF-файлы останутся в хранилище.'],
    [2, '2 книги будут удалены вместе со всем прочитанным. PDF-файлы останутся в хранилище.'],
    [5, '5 книг будут удалены вместе со всем прочитанным. PDF-файлы останутся в хранилище.'],
    [21, '21 книга будет удалена вместе со всем прочитанным. PDF-файлы останутся в хранилище.'],
  ])('is right for %i books', (count, text) => {
    setLocale('ru', TRANSLATIONS);
    expect(t('am.manage.deletesBooksPdfsStay', { count })).toBe(text);
  });

  it('is right for 21 books where only some PDFs go with the collection', () => {
    setLocale('ru', TRANSLATIONS);
    expect(t('am.manage.deletesBooksSomePdfsTrashed', { count: 21 })).toBe(
      '21 книга будет удалена вместе со всем прочитанным. PDF-файлы из папки коллекции отправятся в корзину вместе с ней, остальные останутся в хранилище.',
    );
  });
});
