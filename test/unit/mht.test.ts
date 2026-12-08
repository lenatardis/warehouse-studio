import { describe, expect, it } from 'vitest';
import { decodeQuotedPrintable, instructionHtml, parseMht } from '@/lib/register/mht';

const PNG = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
const mht = (html: string, charset = 'us-ascii') =>
  Buffer.from(
    [
      'MIME-Version: 1.0',
      'Content-Type: multipart/related; boundary="----=_NextPart_X"',
      '',
      'This is a multi-part message.',
      '',
      '------=_NextPart_X',
      'Content-Location: file:///C:/X/doc.htm',
      'Content-Transfer-Encoding: quoted-printable',
      `Content-Type: text/html; charset="${charset}"`,
      '',
      html,
      '',
      '------=_NextPart_X',
      'Content-Location: file:///C:/X/doc.files/image001.png',
      'Content-Transfer-Encoding: base64',
      'Content-Type: image/png',
      '',
      PNG,
      '',
      '------=_NextPart_X--',
      '',
    ].join('\r\n'),
    'latin1',
  );

describe('MHT instructions', () => {
  it('decodes quoted-printable, soft line breaks included', () => {
    expect(decodeQuotedPrintable('a=3Db=\r\nc').toString()).toBe('a=bc');
  });

  it('splits the parts', () => {
    const parts = parseMht(mht('<p>x</p>'));
    expect(parts.map((p) => p.headers.get('content-type'))).toEqual([
      'text/html; charset="us-ascii"',
      'image/png',
    ]);
  });

  it('keeps the text, entities and packed pictures; drops scripts, styles, links and outside images', () => {
    const html = instructionHtml(
      mht(
        [
          '<html><head><style>p{color:red}</style><script>alert(1)</script></head><body>',
          '<h2 class=3DMsoTitle style=3D"x"><b>&#1030;&#1053;&#1057;&#1058;&#1056;&#1059;&#1050;&#1062;&#1030;&#1071;</b></h2>',
          '<p onclick=3D"x()">200&nbsp;=D0=BC=D0=B3 <a href=3D"javascript:x()">link</a></p>',
          '<p>&nbsp;</p>',
          '<p><img src=3D"doc.files/image001.png" alt=3D"f"><img src=3D"https://evil.example/t.png"></p>',
          '<table><tr><td colspan=3D"2" style=3D"x">cell</td></tr></table>',
          '</body></html>',
        ].join('\r\n'),
      ),
    )!;
    expect(html).toContain('<h2><b>ІНСТРУКЦІЯ</b></h2>');
    expect(html).not.toMatch(/script|alert|style|onclick|href|evil|class=/);
    expect(html).toContain('link');
    expect(html).toContain(`<img src="data:image/png;base64,${PNG}" alt="f" />`);
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html).toContain('<td colspan="2">cell</td>');
    expect(html).not.toMatch(/<p>\s*(&nbsp;|\u00a0)?\s*<\/p>/);
  });

  it('decodes a page declared in windows-1251', () => {
    const html = instructionHtml(mht('<p>=CF=F0=E8=EA=EB=E0=E4</p>', 'windows-1251'));
    expect(html).toContain('<p>Приклад</p>');
  });

  it('returns null without a page', () => {
    expect(instructionHtml(Buffer.from('not mime'))).toBeNull();
  });
});
