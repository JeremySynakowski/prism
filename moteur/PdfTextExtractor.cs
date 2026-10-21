using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;

// Extraction du texte des PDF sans dépendance externe : objets et flux
// compressés (FlateDecode, flux d'objets), polices simples et composites
// (ToUnicode, Differences), opérateurs de texte et Form XObjects.
// Syntaxe C# 5 volontaire : Windows PowerShell 5.1 compile avec csc v4.
public sealed class JisPdfText
{
    private const int MaxStreamBytes = 64 * 1024 * 1024;
    private const int MaxOutputChars = 4 * 1024 * 1024;

    private const string WinAnsiHigh = "\u20AC\uFFFD\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\uFFFD\u017D\uFFFD\uFFFD\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\uFFFD\u017E\u0178";
    private const string MacRomanHigh = "\u00C4\u00C5\u00C7\u00C9\u00D1\u00D6\u00DC\u00E1\u00E0\u00E2\u00E4\u00E3\u00E5\u00E7\u00E9\u00E8\u00EA\u00EB\u00ED\u00EC\u00EE\u00EF\u00F1\u00F3\u00F2\u00F4\u00F6\u00F5\u00FA\u00F9\u00FB\u00FC\u2020\u00B0\u00A2\u00A3\u00A7\u2022\u00B6\u00DF\u00AE\u00A9\u2122\u00B4\u00A8\u2260\u00C6\u00D8\u221E\u00B1\u2264\u2265\u00A5\u00B5\u2202\u2211\u220F\u03C0\u222B\u00AA\u00BA\u03A9\u00E6\u00F8\u00BF\u00A1\u00AC\u221A\u0192\u2248\u2206\u00AB\u00BB\u2026\u00A0\u00C0\u00C3\u00D5\u0152\u0153\u2013\u2014\u201C\u201D\u2018\u2019\u00F7\u25CA\u00FF\u0178\u2044\u20AC\u2039\u203A\uFB01\uFB02\u2021\u00B7\u201A\u201E\u2030\u00C2\u00CA\u00C1\u00CB\u00C8\u00CD\u00CE\u00CF\u00CC\u00D3\u00D4\uF8FF\u00D2\u00DA\u00DB\u00D9\u0131\u02C6\u02DC\u00AF\u02D8\u02D9\u02DA\u00B8\u02DD\u02DB\u02C7";
    private const string GlyphNames = "AE=00C6;Aacute=00C1;Abreve=0102;Acircumflex=00C2;Adieresis=00C4;Agrave=00C0;Amacron=0100;Aogonek=0104;Aring=00C5;Atilde=00C3;Cacute=0106;Ccaron=010C;Ccedilla=00C7;Ccircumflex=0108;Cdot=010A;Cdotaccent=010A;Dcaron=010E;Dcroat=0110;Dslash=0110;Eacute=00C9;Ebreve=0114;Ecaron=011A;Ecircumflex=00CA;Edieresis=00CB;Edot=0116;Edotaccent=0116;Egrave=00C8;Emacron=0112;Eng=014A;Eogonek=0118;Eth=00D0;Euro=20AC;Gbreve=011E;Gcedilla=0122;Gcircumflex=011C;Gcommaaccent=0122;Gdot=0120;Gdotaccent=0120;Hbar=0126;Hcircumflex=0124;IJ=0132;Iacute=00CD;Ibreve=012C;Icircumflex=00CE;Idieresis=00CF;Idot=0130;Idotaccent=0130;Igrave=00CC;Imacron=012A;Iogonek=012E;Itilde=0128;Jcircumflex=0134;Kcedilla=0136;Kcommaaccent=0136;Lacute=0139;Lcaron=013D;Lcedilla=013B;Lcommaaccent=013B;Ldot=013F;Ldotaccent=013F;Lslash=0141;Nacute=0143;Ncaron=0147;Ncedilla=0145;Ncommaaccent=0145;Ntilde=00D1;OE=0152;Oacute=00D3;Obreve=014E;Ocircumflex=00D4;Odblacute=0150;Odieresis=00D6;Ograve=00D2;Ohungarumlaut=0150;Omacron=014C;Oslash=00D8;Otilde=00D5;Racute=0154;Rcaron=0158;Rcedilla=0156;Rcommaaccent=0156;Sacute=015A;Scaron=0160;Scedilla=015E;Scircumflex=015C;Tbar=0166;Tcaron=0164;Tcedilla=0162;Tcommaaccent=0162;Thorn=00DE;Uacute=00DA;Ubreve=016C;Ucircumflex=00DB;Udblacute=0170;Udieresis=00DC;Ugrave=00D9;Uhungarumlaut=0170;Umacron=016A;Uogonek=0172;Uring=016E;Utilde=0168;Wcircumflex=0174;Yacute=00DD;Ycircumflex=0176;Ydieresis=0178;Zacute=0179;Zcaron=017D;Zdot=017B;Zdotaccent=017B;aacute=00E1;abreve=0103;acircumflex=00E2;acute=00B4;adieresis=00E4;ae=00E6;afii00208=2015;afii61573=202C;afii61574=202D;afii61575=202E;agrave=00E0;amacron=0101;ampersand=0026;aogonek=0105;aring=00E5;asciicircum=005E;asciitilde=007E;asterisk=002A;asterism=2042;at=0040;atilde=00E3;backslash=005C;bar=007C;braceleft=007B;braceright=007D;bracketleft=005B;bracketright=005D;brokenbar=00A6;bullet=2022;cacute=0107;ccaron=010D;ccedilla=00E7;ccircumflex=0109;cdot=010B;cdotaccent=010B;cedilla=00B8;cent=00A2;circumflex=02C6;colon=003A;comma=002C;controlDEL=007F;copyright=00A9;currency=00A4;dagger=2020;daggerdbl=2021;dbllowline=2017;dblverticalbar=2016;dcaron=010F;dcroat=0111;degree=00B0;dieresis=00A8;divide=00F7;dmacron=0111;dollar=0024;dotlessi=0131;eacute=00E9;ebreve=0115;ecaron=011B;ecircumflex=00EA;edieresis=00EB;edot=0117;edotaccent=0117;egrave=00E8;eight=0038;ellipsis=2026;emacron=0113;emdash=2014;endash=2013;eng=014B;eogonek=0119;equal=003D;eth=00F0;euro=20AC;exclam=0021;exclamdbl=203C;exclamdown=00A1;ff=FB00;ffi=FB03;ffl=FB04;fi=FB01;figuredash=2012;five=0035;fl=FB02;florin=0192;four=0034;fraction=2044;gbreve=011F;gcedilla=0123;gcircumflex=011D;gcommaaccent=0123;gdot=0121;gdotaccent=0121;germandbls=00DF;grave=0060;greater=003E;guillemotleft=00AB;guillemotright=00BB;guilsinglleft=2039;guilsinglright=203A;hbar=0127;hcircumflex=0125;horizontalbar=2015;hyphen=002D;hyphentwo=2010;iacute=00ED;ibreve=012D;icircumflex=00EE;idieresis=00EF;igrave=00EC;ij=0133;ilde=02DC;imacron=012B;iogonek=012F;itilde=0129;jcircumflex=0135;kcedilla=0137;kcommaaccent=0137;kgreenlandic=0138;lacute=013A;lcaron=013E;lcedilla=013C;lcommaaccent=013C;ldot=0140;ldotaccent=0140;less=003C;logicalnot=00AC;longs=017F;lslash=0142;macron=00AF;middot=00B7;minus=2212;minute=2032;mu=00B5;mu1=00B5;multiply=00D7;nacute=0144;napostrophe=0149;nbspace=00A0;ncaron=0148;ncedilla=0146;ncommaaccent=0146;nine=0039;nonbreakingspace=00A0;ntilde=00F1;numbersign=0023;oacute=00F3;obreve=014F;ocircumflex=00F4;odblacute=0151;odieresis=00F6;oe=0153;ograve=00F2;ohungarumlaut=0151;omacron=014D;one=0031;onedotenleader=2024;onehalf=00BD;onequarter=00BC;ordfeminine=00AA;ordmasculine=00BA;oslash=00F8;otilde=00F5;overline=203E;overscore=00AF;paragraph=00B6;parenleft=0028;parenright=0029;percent=0025;period=002E;periodcentered=00B7;perthousand=2030;plus=002B;plusminus=00B1;primereversed=2035;question=003F;questiondown=00BF;quotedbl=0022;quotedblbase=201E;quotedblleft=201C;quotedblright=201D;quoteleft=2018;quoteleftreversed=201B;quotereversed=201B;quoteright=2019;quoterightn=0149;quotesinglbase=201A;quotesingle=0027;racute=0155;rcaron=0159;rcedilla=0157;rcommaaccent=0157;referencemark=203B;registered=00AE;sacute=015B;scaron=0161;scedilla=015F;scircumflex=015D;second=2033;section=00A7;semicolon=003B;seven=0037;sfthyphen=00AD;six=0036;slash=002F;slong=017F;softhyphen=00AD;space=0020;spacehackarabic=0020;sterling=00A3;tbar=0167;tcaron=0165;tcedilla=0163;tcommaaccent=0163;thorn=00FE;three=0033;threequarters=00BE;tilde=02DC;trademark=2122;two=0032;twodotenleader=2025;twodotleader=2025;uacute=00FA;ubreve=016D;ucircumflex=00FB;udblacute=0171;udieresis=00FC;ugrave=00F9;uhungarumlaut=0171;umacron=016B;underscore=005F;underscoredbl=2017;uogonek=0173;uring=016F;utilde=0169;verticalbar=007C;wcircumflex=0175;yacute=00FD;ycircumflex=0177;ydieresis=00FF;yen=00A5;zacute=017A;zcaron=017E;zdot=017C;zdotaccent=017C;zero=0030";

    private sealed class PdfObject
    {
        public string Body;
        public byte[] Raw;
        public byte[] Decoded;
        public bool DecodeDone;
    }

    private sealed class PdfName
    {
        public string Value;
        public PdfName(string value) { Value = value; }
    }

    private sealed class PdfString
    {
        public byte[] Bytes;
        public PdfString(byte[] bytes) { Bytes = bytes; }
    }

    private sealed class Mark
    {
        public string Kind;
        public Mark(string kind) { Kind = kind; }
    }

    private sealed class CodeRange
    {
        public int Length;
        public uint Low;
        public uint High;
    }

    private sealed class FontInfo
    {
        public bool Composite;
        public List<CodeRange> CodeSpace = new List<CodeRange>();
        public Dictionary<uint, string> ToUnicode;
        public string[] SimpleMap;
        public Dictionary<uint, double> Widths = new Dictionary<uint, double>();
        public double DefaultWidth = 500;
    }

    private sealed class Resources
    {
        public string Raw;
        public Dictionary<string, string> Fonts = new Dictionary<string, string>();
        public Dictionary<string, string> XObjects = new Dictionary<string, string>();
    }

    private sealed class GraphicsState
    {
        public double[] Ctm = Identity();
        public FontInfo Font;
        public double FontSize = 10;
        public double CharSpace;
        public double WordSpace;
        public double HScale = 1;
        public double Leading;

        public GraphicsState Clone()
        {
            GraphicsState copy = (GraphicsState)MemberwiseClone();
            copy.Ctm = (double[])Ctm.Clone();
            return copy;
        }
    }

    private static readonly Encoding Latin1 = Encoding.GetEncoding(28591);
    private static readonly Regex ObjectHeader = new Regex(@"(\d+)\s+(\d+)\s+obj\b", RegexOptions.Compiled);
    private static readonly Regex RefPattern = new Regex(@"^(\d+)\s+(\d+)\s+R$", RegexOptions.Compiled);
    private static Dictionary<string, char> glyphTable;

    private readonly string text;
    private readonly Dictionary<int, PdfObject> objects = new Dictionary<int, PdfObject>();
    private readonly Dictionary<string, FontInfo> fontCache = new Dictionary<string, FontInfo>();
    private readonly Dictionary<string, Resources> resourceCache = new Dictionary<string, Resources>();
    private readonly HashSet<string> activeForms = new HashSet<string>();
    private readonly StringBuilder output = new StringBuilder();
    private readonly FontInfo fallbackFont;

    private GraphicsState gs = new GraphicsState();
    private Stack<GraphicsState> gsStack = new Stack<GraphicsState>();
    private double[] tm = Identity();
    private double[] tlm = Identity();
    private bool hasLast;
    private double lastX;
    private double lastY;

    private JisPdfText(byte[] data)
    {
        text = Latin1.GetString(data);
        fallbackFont = new FontInfo();
        fallbackFont.SimpleMap = BaseEncoding("/WinAnsiEncoding");
    }

    public static string Extract(byte[] data)
    {
        if (data == null || data.Length < 16) return "";
        JisPdfText extractor = new JisPdfText(data);
        string result = extractor.Run();
        return LooksReadable(result) ? result : "";
    }

    private string Run()
    {
        // Un PDF chiffré ne peut pas être lu sans déchiffrement : l'appelant
        // transmettra alors le fichier brut à l'IA.
        if (Regex.IsMatch(text, @"/Encrypt\s*(?:\d+\s+\d+\s+R|<<)")) return "";

        ParseObjects();
        ExpandObjectStreams();

        foreach (KeyValuePair<string, string> page in CollectPages())
        {
            try
            {
                ProcessPage(page.Key, page.Value);
            }
            catch (Exception)
            {
                // Une page malformée ne doit pas empêcher la lecture des autres.
            }
            if (output.Length > MaxOutputChars) break;
        }

        return CleanOutput(output.ToString());
    }

    // ---------------------------------------------------------------- Objets

    private void ParseObjects()
    {
        int pos = 0;
        while (pos < text.Length)
        {
            Match m = ObjectHeader.Match(text, pos);
            if (!m.Success) break;

            int number = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture);
            int bodyStart = m.Index + m.Length;
            int cursor = SkipWhite(bodyStart);
            PdfObject obj = new PdfObject();
            int next;

            if (StartsWith(cursor, "<<"))
            {
                int dictEnd = SkipValue(cursor);
                int afterDict = SkipWhite(dictEnd);
                if (StartsWith(afterDict, "stream"))
                {
                    int dataStart = afterDict + 6;
                    if (dataStart < text.Length && text[dataStart] == '\r') dataStart++;
                    if (dataStart < text.Length && text[dataStart] == '\n') dataStart++;
                    string dict = text.Substring(cursor, dictEnd - cursor);
                    int dataEnd = FindStreamEnd(dict, dataStart);
                    obj.Body = dict;
                    obj.Raw = new byte[dataEnd - dataStart];
                    for (int i = 0; i < obj.Raw.Length; i++) obj.Raw[i] = (byte)text[dataStart + i];
                    int endStream = text.IndexOf("endstream", dataEnd, StringComparison.Ordinal);
                    next = endStream < 0 ? dataEnd : endStream + 9;
                    objects[number] = obj;
                    int endObjAfterStream = text.IndexOf("endobj", next, StringComparison.Ordinal);
                    pos = endObjAfterStream < 0 ? next : endObjAfterStream + 6;
                    continue;
                }
            }

            int endObj = text.IndexOf("endobj", bodyStart, StringComparison.Ordinal);
            int bodyEnd = endObj < 0 ? Math.Min(text.Length, bodyStart + 4096) : endObj;
            obj.Body = text.Substring(bodyStart, bodyEnd - bodyStart).Trim();
            objects[number] = obj;
            pos = endObj < 0 ? bodyEnd : endObj + 6;
        }
    }

    private int FindStreamEnd(string dict, int dataStart)
    {
        Dictionary<string, string> d = ParseDict(dict);
        string lengthRaw;
        if (d.TryGetValue("Length", out lengthRaw))
        {
            int length;
            if (int.TryParse(lengthRaw.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out length) &&
                length >= 0 && dataStart + length <= text.Length)
            {
                int check = SkipWhite(dataStart + length);
                if (StartsWith(check, "endstream")) return dataStart + length;
            }
        }

        int end = text.IndexOf("endstream", dataStart, StringComparison.Ordinal);
        if (end < 0) return text.Length;
        if (end > dataStart && text[end - 1] == '\n') end--;
        if (end > dataStart && text[end - 1] == '\r') end--;
        return end;
    }

    private void ExpandObjectStreams()
    {
        List<PdfObject> streams = new List<PdfObject>();
        foreach (PdfObject obj in objects.Values)
        {
            if (obj.Raw != null && NameValue(ParseDict(obj.Body), "Type") == "/ObjStm") streams.Add(obj);
        }

        foreach (PdfObject stream in streams)
        {
            Dictionary<string, string> d = ParseDict(stream.Body);
            int count = (int)ToNumber(Resolve(Get(d, "N")));
            int first = (int)ToNumber(Resolve(Get(d, "First")));
            byte[] data = DecodeStream(stream);
            if (data == null || first <= 0 || first > data.Length || count <= 0) continue;

            string content = Latin1.GetString(data);
            string[] header = content.Substring(0, first).Split(new char[] { ' ', '\r', '\n', '\t', '\f', '\0' }, StringSplitOptions.RemoveEmptyEntries);
            List<int> numbers = new List<int>();
            List<int> offsets = new List<int>();
            for (int i = 0; i + 1 < header.Length && numbers.Count < count; i += 2)
            {
                int num, off;
                if (!int.TryParse(header[i], out num) || !int.TryParse(header[i + 1], out off)) break;
                numbers.Add(num);
                offsets.Add(first + off);
            }

            for (int i = 0; i < numbers.Count; i++)
            {
                if (objects.ContainsKey(numbers[i])) continue;
                int start = offsets[i];
                int end = i + 1 < offsets.Count ? offsets[i + 1] : content.Length;
                if (start < 0 || start > content.Length || end < start) continue;
                PdfObject inner = new PdfObject();
                inner.Body = content.Substring(start, Math.Min(end, content.Length) - start).Trim();
                objects[numbers[i]] = inner;
            }
        }
    }

    private PdfObject ResolveObject(string raw)
    {
        if (raw == null) return null;
        Match m = RefPattern.Match(raw.Trim());
        if (!m.Success) return null;
        PdfObject obj;
        return objects.TryGetValue(int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture), out obj) ? obj : null;
    }

    private string Resolve(string raw)
    {
        for (int guard = 0; guard < 8 && raw != null; guard++)
        {
            PdfObject obj = ResolveObject(raw);
            if (obj == null) return raw.Trim();
            raw = obj.Body;
        }
        return raw;
    }

    private byte[] DecodeStream(PdfObject obj)
    {
        if (obj == null || obj.Raw == null) return null;
        if (obj.DecodeDone) return obj.Decoded;
        obj.DecodeDone = true;

        Dictionary<string, string> d = ParseDict(obj.Body);
        List<string> filters = new List<string>();
        string filterRaw = Get(d, "Filter");
        if (filterRaw != null)
        {
            filterRaw = Resolve(filterRaw);
            if (filterRaw.StartsWith("[", StringComparison.Ordinal)) { foreach (string item in ParseArray(filterRaw)) filters.Add(Resolve(item)); }
            else filters.Add(filterRaw);
        }

        byte[] data = obj.Raw;
        foreach (string filter in filters)
        {
            if (filter == "/FlateDecode" || filter == "/Fl") data = Inflate(data);
            else if (filter == "/ASCIIHexDecode" || filter == "/AHx") data = AsciiHexDecode(data);
            else if (filter == "/ASCII85Decode" || filter == "/A85") data = Ascii85Decode(data);
            else data = null;
            if (data == null) break;
        }

        obj.Decoded = data;
        return data;
    }

    private static byte[] Inflate(byte[] data)
    {
        if (data == null || data.Length < 2) return null;
        int offset = ((data[0] & 0x0F) == 8 && ((data[0] << 8) | data[1]) % 31 == 0) ? 2 : 0;
        using (MemoryStream input = new MemoryStream(data, offset, data.Length - offset))
        using (DeflateStream inflater = new DeflateStream(input, CompressionMode.Decompress))
        using (MemoryStream result = new MemoryStream())
        {
            byte[] buffer = new byte[16384];
            try
            {
                int read;
                while ((read = inflater.Read(buffer, 0, buffer.Length)) > 0)
                {
                    result.Write(buffer, 0, read);
                    if (result.Length > MaxStreamBytes) break;
                }
            }
            catch (Exception)
            {
                // Flux tronqué ou checksum invalide : on garde ce qui a été décompressé.
            }
            return result.Length > 0 ? result.ToArray() : null;
        }
    }

    private static byte[] AsciiHexDecode(byte[] data)
    {
        MemoryStream result = new MemoryStream();
        int high = -1;
        foreach (byte b in data)
        {
            if (b == '>') break;
            int v = HexValue(b);
            if (v < 0) continue;
            if (high < 0) high = v;
            else { result.WriteByte((byte)(high * 16 + v)); high = -1; }
        }
        if (high >= 0) result.WriteByte((byte)(high * 16));
        return result.ToArray();
    }

    private static byte[] Ascii85Decode(byte[] data)
    {
        MemoryStream result = new MemoryStream();
        uint tuple = 0;
        int count = 0;
        for (int i = 0; i < data.Length; i++)
        {
            byte b = data[i];
            if (b == '~') break;
            if (b == 'z' && count == 0) { result.Write(new byte[4], 0, 4); continue; }
            if (b < '!' || b > 'u') continue;
            tuple = tuple * 85 + (uint)(b - '!');
            if (++count == 5)
            {
                result.WriteByte((byte)(tuple >> 24)); result.WriteByte((byte)(tuple >> 16));
                result.WriteByte((byte)(tuple >> 8)); result.WriteByte((byte)tuple);
                tuple = 0; count = 0;
            }
        }
        if (count > 1)
        {
            for (int i = count; i < 5; i++) tuple = tuple * 85 + 84;
            for (int i = 0; i < count - 1; i++) result.WriteByte((byte)(tuple >> (24 - 8 * i)));
        }
        return result.ToArray();
    }

    // ------------------------------------------------- Syntaxe des valeurs

    private int SkipWhite(int pos)
    {
        while (pos < text.Length)
        {
            char c = text[pos];
            if (c == '%') { while (pos < text.Length && text[pos] != '\n' && text[pos] != '\r') pos++; continue; }
            if (!IsWhite(c)) break;
            pos++;
        }
        return pos;
    }

    private bool StartsWith(int pos, string value)
    {
        return pos >= 0 && pos + value.Length <= text.Length && string.CompareOrdinal(text, pos, value, 0, value.Length) == 0;
    }

    // Retourne la position qui suit la valeur PDF commençant à pos.
    private static int SkipValue(string s, int pos)
    {
        return SkipValue(s, pos, 0);
    }

    private static int SkipValue(string s, int pos, int depth)
    {
        int n = s.Length;
        // Imbrication anormale (PDF corrompu ou piégé) : on évite le débordement de pile.
        if (depth > 200) return n;
        while (pos < n && IsWhite(s[pos])) pos++;
        if (pos >= n) return n;
        char c = s[pos];

        if (c == '<' && pos + 1 < n && s[pos + 1] == '<')
        {
            pos += 2;
            while (pos < n)
            {
                while (pos < n && IsWhite(s[pos])) pos++;
                if (pos + 1 < n && s[pos] == '>' && s[pos + 1] == '>') return pos + 2;
                if (pos >= n) return n;
                int next = SkipValue(s, pos, depth + 1);
                pos = next > pos ? next : pos + 1;
            }
            return n;
        }
        if (c == '[')
        {
            pos++;
            while (pos < n)
            {
                while (pos < n && IsWhite(s[pos])) pos++;
                if (pos < n && s[pos] == ']') return pos + 1;
                if (pos >= n) return n;
                int next = SkipValue(s, pos, depth + 1);
                pos = next > pos ? next : pos + 1;
            }
            return n;
        }
        if (c == '(')
        {
            int parens = 0;
            for (; pos < n; pos++)
            {
                if (s[pos] == '\\') { pos++; continue; }
                if (s[pos] == '(') parens++;
                else if (s[pos] == ')' && --parens == 0) return pos + 1;
            }
            return n;
        }
        if (c == '<')
        {
            int end = s.IndexOf('>', pos);
            return end < 0 ? n : end + 1;
        }
        if (c == '/')
        {
            pos++;
            while (pos < n && !IsWhite(s[pos]) && !IsDelimiter(s[pos])) pos++;
            return pos;
        }
        if (c == ']' || c == '>' || c == ')' || c == '{' || c == '}') return pos + 1;

        int start = pos;
        while (pos < n && !IsWhite(s[pos]) && !IsDelimiter(s[pos])) pos++;
        // Référence indirecte « 12 0 R » : trois jetons forment une seule valeur.
        if (IsInteger(s, start, pos))
        {
            int p2 = pos;
            while (p2 < n && IsWhite(s[p2])) p2++;
            int s2 = p2;
            while (p2 < n && char.IsDigit(s[p2])) p2++;
            if (p2 > s2)
            {
                int p3 = p2;
                while (p3 < n && IsWhite(s[p3])) p3++;
                if (p3 < n && s[p3] == 'R' && (p3 + 1 >= n || IsWhite(s[p3 + 1]) || IsDelimiter(s[p3 + 1]))) return p3 + 1;
            }
        }
        return pos;
    }

    private int SkipValue(int pos)
    {
        return SkipValue(text, pos);
    }

    private static bool IsInteger(string s, int start, int end)
    {
        if (end <= start) return false;
        for (int i = start; i < end; i++) if (!char.IsDigit(s[i])) return false;
        return true;
    }

    private static Dictionary<string, string> ParseDict(string raw)
    {
        Dictionary<string, string> result = new Dictionary<string, string>();
        if (raw == null) return result;
        int pos = raw.IndexOf("<<", StringComparison.Ordinal);
        if (pos < 0) return result;
        pos += 2;
        int n = raw.Length;
        while (pos < n)
        {
            while (pos < n && IsWhite(raw[pos])) pos++;
            if (pos >= n || (raw[pos] == '>' && pos + 1 < n && raw[pos + 1] == '>')) break;
            if (raw[pos] != '/') { pos = Math.Max(pos + 1, SkipValue(raw, pos)); continue; }
            int keyEnd = SkipValue(raw, pos);
            string key = raw.Substring(pos + 1, keyEnd - pos - 1);
            int valueEnd = SkipValue(raw, keyEnd);
            result[key] = raw.Substring(keyEnd, valueEnd - keyEnd).Trim();
            pos = valueEnd;
        }
        return result;
    }

    private static List<string> ParseArray(string raw)
    {
        List<string> result = new List<string>();
        if (raw == null) return result;
        int pos = raw.IndexOf('[');
        if (pos < 0) return result;
        pos++;
        int n = raw.Length;
        while (pos < n)
        {
            while (pos < n && IsWhite(raw[pos])) pos++;
            if (pos >= n || raw[pos] == ']') break;
            int end = SkipValue(raw, pos);
            if (end <= pos) end = pos + 1;
            result.Add(raw.Substring(pos, end - pos).Trim());
            pos = end;
        }
        return result;
    }

    private static string Get(Dictionary<string, string> d, string key)
    {
        string value;
        return d.TryGetValue(key, out value) ? value : null;
    }

    private string NameValue(Dictionary<string, string> d, string key)
    {
        string value = Get(d, key);
        return value == null ? null : Resolve(value);
    }

    private static double ToNumber(string raw)
    {
        double value;
        if (raw != null && double.TryParse(raw.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out value)) return value;
        return 0;
    }

    // ------------------------------------------------------------------ Pages

    private List<KeyValuePair<string, string>> CollectPages()
    {
        List<KeyValuePair<string, string>> pages = new List<KeyValuePair<string, string>>();
        MatchCollection roots = Regex.Matches(text, @"/Root\s+(\d+\s+\d+\s+R)");
        for (int i = roots.Count - 1; i >= 0 && pages.Count == 0; i--)
        {
            string catalog = Resolve(roots[i].Groups[1].Value);
            string pagesRef = Get(ParseDict(catalog), "Pages");
            if (pagesRef != null) WalkPages(pagesRef, null, pages, new HashSet<string>(), 0);
        }

        if (pages.Count == 0)
        {
            // Arbre de pages illisible : on prend les pages dans l'ordre des objets.
            List<int> numbers = new List<int>(objects.Keys);
            numbers.Sort();
            foreach (int number in numbers)
            {
                Dictionary<string, string> d = ParseDict(objects[number].Body);
                if (NameValue(d, "Type") == "/Page") pages.Add(new KeyValuePair<string, string>(objects[number].Body, Get(d, "Resources")));
            }
        }
        return pages;
    }

    private void WalkPages(string nodeRaw, string inheritedResources, List<KeyValuePair<string, string>> pages, HashSet<string> visited, int depth)
    {
        if (depth > 64 || pages.Count > 5000) return;
        string key = nodeRaw.Trim();
        if (RefPattern.IsMatch(key) && !visited.Add(key)) return;

        string node = Resolve(nodeRaw);
        Dictionary<string, string> d = ParseDict(node);
        string resources = Get(d, "Resources") ?? inheritedResources;
        string kids = Get(d, "Kids");

        if (kids != null && NameValue(d, "Type") != "/Page")
        {
            foreach (string kid in ParseArray(Resolve(kids))) WalkPages(kid, resources, pages, visited, depth + 1);
        }
        else
        {
            pages.Add(new KeyValuePair<string, string>(node, resources));
        }
    }

    private void ProcessPage(string pageRaw, string resourcesRaw)
    {
        Dictionary<string, string> d = ParseDict(pageRaw);
        string contents = Get(d, "Contents");
        if (contents == null) return;

        List<string> parts = new List<string>();
        PdfObject single = ResolveObject(contents);
        if (single != null && single.Raw != null) parts.Add(contents);
        else foreach (string item in ParseArray(Resolve(contents))) parts.Add(item);

        MemoryStream content = new MemoryStream();
        foreach (string part in parts)
        {
            byte[] data = DecodeStream(ResolveObject(part));
            if (data == null) continue;
            content.Write(data, 0, data.Length);
            content.WriteByte((byte)'\n');
        }

        gs = new GraphicsState();
        gsStack = new Stack<GraphicsState>();
        hasLast = false;
        if (output.Length > 0) output.Append("\n\n");
        RunContent(content.ToArray(), LoadResources(resourcesRaw), 0);
    }

    private Resources LoadResources(string raw)
    {
        string key = raw == null ? "" : raw.Trim();
        Resources res;
        if (resourceCache.TryGetValue(key, out res)) return res;

        res = new Resources();
        res.Raw = raw;
        Dictionary<string, string> d = ParseDict(Resolve(raw));
        foreach (KeyValuePair<string, string> font in ParseDict(Resolve(Get(d, "Font")))) res.Fonts[font.Key] = font.Value;
        foreach (KeyValuePair<string, string> xo in ParseDict(Resolve(Get(d, "XObject")))) res.XObjects[xo.Key] = xo.Value;
        resourceCache[key] = res;
        return res;
    }

    // ---------------------------------------------------------------- Polices

    private FontInfo LoadFont(string raw)
    {
        if (raw == null) return fallbackFont;
        string key = raw.Trim();
        FontInfo font;
        if (fontCache.TryGetValue(key, out font)) return font;

        font = new FontInfo();
        fontCache[key] = font;
        Dictionary<string, string> d = ParseDict(Resolve(raw));
        font.Composite = NameValue(d, "Subtype") == "/Type0";

        PdfObject toUnicode = ResolveObject(Get(d, "ToUnicode"));
        byte[] cmap = DecodeStream(toUnicode);
        if (cmap != null) ParseCMap(Latin1.GetString(cmap), font);

        if (font.Composite)
        {
            font.DefaultWidth = 1000;
            List<string> descendants = ParseArray(Resolve(Get(d, "DescendantFonts")));
            if (descendants.Count > 0)
            {
                Dictionary<string, string> cid = ParseDict(Resolve(descendants[0]));
                string dw = Get(cid, "DW");
                if (dw != null) font.DefaultWidth = ToNumber(Resolve(dw));
                ParseCidWidths(Resolve(Get(cid, "W")), font);
            }
            // Identity-H/V : codes toujours sur 2 octets, quel que soit l'espace
            // de codes déclaré par la table ToUnicode.
            string cmapName = NameValue(d, "Encoding");
            if (cmapName == "/Identity-H" || cmapName == "/Identity-V") font.CodeSpace.Clear();
            if (font.CodeSpace.Count == 0)
            {
                CodeRange two = new CodeRange();
                two.Length = 2; two.Low = 0; two.High = 0xFFFF;
                font.CodeSpace.Add(two);
            }
        }
        else
        {
            string[] map = BaseEncoding("/WinAnsiEncoding");
            string encoding = Get(d, "Encoding");
            if (encoding != null)
            {
                string enc = Resolve(encoding);
                if (enc.StartsWith("/", StringComparison.Ordinal)) map = BaseEncoding(enc);
                else
                {
                    Dictionary<string, string> ed = ParseDict(enc);
                    string baseEnc = NameValue(ed, "BaseEncoding");
                    if (baseEnc != null) map = BaseEncoding(baseEnc);
                    ApplyDifferences(map, Resolve(Get(ed, "Differences")));
                }
            }
            font.SimpleMap = map;

            int firstChar = (int)ToNumber(Resolve(Get(d, "FirstChar")));
            List<string> widths = ParseArray(Resolve(Get(d, "Widths")));
            for (int i = 0; i < widths.Count; i++) font.Widths[(uint)(firstChar + i)] = ToNumber(Resolve(widths[i]));
            Dictionary<string, string> descriptor = ParseDict(Resolve(Get(d, "FontDescriptor")));
            string missing = Get(descriptor, "MissingWidth");
            if (missing != null && ToNumber(Resolve(missing)) > 0) font.DefaultWidth = ToNumber(Resolve(missing));
        }
        return font;
    }

    private void ParseCidWidths(string raw, FontInfo font)
    {
        List<string> items = ParseArray(raw);
        int i = 0;
        while (i < items.Count)
        {
            uint first = (uint)ToNumber(items[i]);
            if (i + 1 >= items.Count) break;
            string second = Resolve(items[i + 1]);
            if (second.StartsWith("[", StringComparison.Ordinal))
            {
                List<string> list = ParseArray(second);
                for (int k = 0; k < list.Count; k++) font.Widths[first + (uint)k] = ToNumber(Resolve(list[k]));
                i += 2;
            }
            else
            {
                if (i + 2 >= items.Count) break;
                uint last = (uint)ToNumber(second);
                double w = ToNumber(Resolve(items[i + 2]));
                for (uint c = first; c <= last && c - first < 65536; c++) font.Widths[c] = w;
                i += 3;
            }
        }
    }

    private static readonly Regex HexToken = new Regex(@"<([0-9A-Fa-f\s]*)>", RegexOptions.Compiled);

    private static void ParseCMap(string cmap, FontInfo font)
    {
        font.ToUnicode = new Dictionary<uint, string>();

        foreach (Match block in Regex.Matches(cmap, @"begincodespacerange(.*?)endcodespacerange", RegexOptions.Singleline))
        {
            MatchCollection hex = HexToken.Matches(block.Groups[1].Value);
            for (int i = 0; i + 1 < hex.Count; i += 2)
            {
                string low = Clean(hex[i].Groups[1].Value);
                CodeRange range = new CodeRange();
                range.Length = Math.Max(1, low.Length / 2);
                range.Low = ParseHex(low);
                range.High = ParseHex(Clean(hex[i + 1].Groups[1].Value));
                font.CodeSpace.Add(range);
            }
        }

        foreach (Match block in Regex.Matches(cmap, @"beginbfchar(.*?)endbfchar", RegexOptions.Singleline))
        {
            MatchCollection hex = HexToken.Matches(block.Groups[1].Value);
            for (int i = 0; i + 1 < hex.Count; i += 2)
            {
                font.ToUnicode[ParseHex(Clean(hex[i].Groups[1].Value))] = Utf16(Clean(hex[i + 1].Groups[1].Value));
            }
        }

        Regex rangeEntry = new Regex(@"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f\s]*)>|\[([^\]]*)\])");
        foreach (Match block in Regex.Matches(cmap, @"beginbfrange(.*?)endbfrange", RegexOptions.Singleline))
        {
            foreach (Match entry in rangeEntry.Matches(block.Groups[1].Value))
            {
                uint low = ParseHex(entry.Groups[1].Value);
                uint high = ParseHex(entry.Groups[2].Value);
                if (high < low || high - low > 65535) continue;
                if (entry.Groups[3].Success)
                {
                    string start = Utf16(Clean(entry.Groups[3].Value));
                    if (start.Length == 0) continue;
                    string prefix = start.Substring(0, start.Length - 1);
                    int last = start[start.Length - 1];
                    for (uint c = low; c <= high; c++) font.ToUnicode[c] = prefix + (char)(last + (int)(c - low));
                }
                else
                {
                    MatchCollection list = HexToken.Matches(entry.Groups[4].Value);
                    for (int k = 0; k < list.Count && low + k <= high; k++) font.ToUnicode[low + (uint)k] = Utf16(Clean(list[k].Groups[1].Value));
                }
            }
        }
    }

    private static string[] BaseEncoding(string name)
    {
        string[] map = new string[256];
        for (int i = 0; i < 256; i++)
        {
            if (i < 32) map[i] = "";
            else if (i < 128) map[i] = ((char)i).ToString();
            else if (name == "/MacRomanEncoding") map[i] = MacRomanHigh[i - 128].ToString();
            else if (i < 160) map[i] = WinAnsiHigh[i - 128] == '\uFFFD' ? "" : WinAnsiHigh[i - 128].ToString();
            else map[i] = ((char)i).ToString();
        }
        if (name == "/StandardEncoding") { map[39] = "\u2019"; map[96] = "\u2018"; }
        return map;
    }

    private void ApplyDifferences(string[] map, string raw)
    {
        int code = 0;
        foreach (string item in ParseArray(raw))
        {
            if (item.StartsWith("/", StringComparison.Ordinal))
            {
                if (code >= 0 && code < 256)
                {
                    string value = GlyphToUnicode(item.Substring(1));
                    if (value != null) map[code] = value;
                }
                code++;
            }
            else code = (int)ToNumber(item);
        }
    }

    private static string GlyphToUnicode(string name)
    {
        if (glyphTable == null)
        {
            Dictionary<string, char> table = new Dictionary<string, char>();
            foreach (string pair in GlyphNames.Split(';'))
            {
                int eq = pair.IndexOf('=');
                if (eq > 0) table[pair.Substring(0, eq)] = (char)Convert.ToInt32(pair.Substring(eq + 1), 16);
            }
            glyphTable = table;
        }

        int dot = name.IndexOf('.');
        if (dot > 0) name = name.Substring(0, dot);
        char c;
        if (glyphTable.TryGetValue(name, out c)) return c.ToString();
        if (name.Length == 1) return name;
        if (name.IndexOf('_') > 0)
        {
            // Ligature nommée par ses composants (ex. « f_f_i »).
            StringBuilder parts = new StringBuilder();
            foreach (string part in name.Split('_'))
            {
                string value = GlyphToUnicode(part);
                if (value == null) return null;
                parts.Append(value);
            }
            return parts.ToString();
        }
        if (name.StartsWith("uni", StringComparison.Ordinal) && name.Length >= 7)
        {
            StringBuilder sb = new StringBuilder();
            for (int i = 3; i + 4 <= name.Length; i += 4)
            {
                int v;
                if (!int.TryParse(name.Substring(i, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out v)) return null;
                sb.Append((char)v);
            }
            return sb.ToString();
        }
        if (name.StartsWith("u", StringComparison.Ordinal) && name.Length >= 5 && name.Length <= 7)
        {
            int v;
            if (int.TryParse(name.Substring(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out v) && v <= 0x10FFFF) return char.ConvertFromUtf32(v);
        }
        return null;
    }

    // ----------------------------------------------------- Flux de contenu

    private void RunContent(byte[] data, Resources res, int depth)
    {
        if (data == null) return;
        List<object> operands = new List<object>();
        int i = 0, n = data.Length;
        while (i < n)
        {
            byte c = data[i];
            if (IsWhite((char)c)) { i++; continue; }
            if (c == '%') { while (i < n && data[i] != '\n' && data[i] != '\r') i++; continue; }
            if (c == '(') { operands.Add(new PdfString(ReadLiteral(data, ref i))); continue; }
            if (c == '<')
            {
                if (i + 1 < n && data[i + 1] == '<') { operands.Add(new Mark("<<")); i += 2; }
                else operands.Add(new PdfString(ReadHexString(data, ref i)));
                continue;
            }
            if (c == '>') { if (i + 1 < n && data[i + 1] == '>') { CloseCollection(operands, "<<"); i += 2; } else i++; continue; }
            if (c == '[') { operands.Add(new Mark("[")); i++; continue; }
            if (c == ']') { CloseCollection(operands, "["); i++; continue; }
            if (c == '/') { operands.Add(new PdfName(ReadName(data, ref i))); continue; }
            if (c == '{' || c == '}' || c == ')') { i++; continue; }

            int start = i;
            while (i < n && !IsWhite((char)data[i]) && !IsDelimiter((char)data[i])) i++;
            string token = Encoding.ASCII.GetString(data, start, i - start);
            double number;
            char first = token[0];
            if ((char.IsDigit(first) || first == '-' || first == '+' || first == '.') &&
                double.TryParse(token, NumberStyles.Float, CultureInfo.InvariantCulture, out number))
            {
                operands.Add(number);
                continue;
            }
            if (token == "true" || token == "false" || token == "null") { operands.Add(token); continue; }
            if (token == "BI") { i = SkipInlineImage(data, i); operands.Clear(); continue; }

            Execute(token, operands, res, depth);
            operands.Clear();
            if (output.Length > MaxOutputChars) return;
        }
    }

    private static void CloseCollection(List<object> operands, string kind)
    {
        for (int k = operands.Count - 1; k >= 0; k--)
        {
            Mark mark = operands[k] as Mark;
            if (mark == null || mark.Kind != kind) continue;
            List<object> items = operands.GetRange(k + 1, operands.Count - k - 1);
            operands.RemoveRange(k, operands.Count - k);
            if (kind == "[") operands.Add(items);
            else operands.Add(new Mark("dict"));
            return;
        }
    }

    private static int SkipInlineImage(byte[] data, int i)
    {
        int n = data.Length;
        for (; i + 2 < n; i++)
        {
            if (IsWhite((char)data[i]) && data[i + 1] == 'I' && data[i + 2] == 'D' && (i + 3 >= n || IsWhite((char)data[i + 3]))) { i += 4; break; }
        }
        for (; i + 2 < n; i++)
        {
            if (IsWhite((char)data[i]) && data[i + 1] == 'E' && data[i + 2] == 'I' && (i + 3 >= n || IsWhite((char)data[i + 3]) || IsDelimiter((char)data[i + 3]))) return i + 3;
        }
        return n;
    }

    private static byte[] ReadLiteral(byte[] data, ref int i)
    {
        MemoryStream result = new MemoryStream();
        int depth = 1;
        int n = data.Length;
        i++;
        while (i < n)
        {
            byte b = data[i++];
            if (b == '\\')
            {
                if (i >= n) break;
                byte e = data[i++];
                switch ((char)e)
                {
                    case 'n': result.WriteByte(10); break;
                    case 'r': result.WriteByte(13); break;
                    case 't': result.WriteByte(9); break;
                    case 'b': result.WriteByte(8); break;
                    case 'f': result.WriteByte(12); break;
                    case '\r': if (i < n && data[i] == '\n') i++; break;
                    case '\n': break;
                    default:
                        if (e >= '0' && e <= '7')
                        {
                            int value = e - '0';
                            for (int k = 0; k < 2 && i < n && data[i] >= '0' && data[i] <= '7'; k++) value = value * 8 + (data[i++] - '0');
                            result.WriteByte((byte)value);
                        }
                        else result.WriteByte(e);
                        break;
                }
                continue;
            }
            if (b == '(') depth++;
            else if (b == ')' && --depth == 0) break;
            result.WriteByte(b);
        }
        return result.ToArray();
    }

    private static byte[] ReadHexString(byte[] data, ref int i)
    {
        int end = i + 1;
        while (end < data.Length && data[end] != '>') end++;
        byte[] slice = new byte[Math.Max(0, end - i - 1)];
        Array.Copy(data, i + 1, slice, 0, slice.Length);
        i = Math.Min(data.Length, end + 1);
        return AsciiHexDecode(slice);
    }

    private static string ReadName(byte[] data, ref int i)
    {
        StringBuilder sb = new StringBuilder();
        i++;
        while (i < data.Length && !IsWhite((char)data[i]) && !IsDelimiter((char)data[i]))
        {
            if (data[i] == '#' && i + 2 < data.Length && HexValue(data[i + 1]) >= 0 && HexValue(data[i + 2]) >= 0)
            {
                sb.Append((char)(HexValue(data[i + 1]) * 16 + HexValue(data[i + 2])));
                i += 3;
            }
            else sb.Append((char)data[i++]);
        }
        return sb.ToString();
    }

    private static double Num(List<object> ops, int fromEnd)
    {
        int index = ops.Count - fromEnd;
        if (index < 0 || index >= ops.Count || !(ops[index] is double)) return 0;
        return (double)ops[index];
    }

    private void Execute(string op, List<object> ops, Resources res, int depth)
    {
        switch (op)
        {
            case "q": gsStack.Push(gs.Clone()); break;
            case "Q": if (gsStack.Count > 0) gs = gsStack.Pop(); break;
            case "cm":
                if (ops.Count >= 6) gs.Ctm = Multiply(new double[] { Num(ops, 6), Num(ops, 5), Num(ops, 4), Num(ops, 3), Num(ops, 2), Num(ops, 1) }, gs.Ctm);
                break;
            case "BT": tm = Identity(); tlm = Identity(); break;
            case "Tf":
                if (ops.Count >= 2)
                {
                    PdfName name = ops[ops.Count - 2] as PdfName;
                    string fontRef = null;
                    if (name != null) res.Fonts.TryGetValue(name.Value, out fontRef);
                    gs.Font = fontRef != null ? LoadFont(fontRef) : fallbackFont;
                    gs.FontSize = Num(ops, 1);
                }
                break;
            case "Tc": gs.CharSpace = Num(ops, 1); break;
            case "Tw": gs.WordSpace = Num(ops, 1); break;
            case "Tz": gs.HScale = Num(ops, 1) / 100.0; break;
            case "TL": gs.Leading = Num(ops, 1); break;
            case "Td": MoveLine(Num(ops, 2), Num(ops, 1)); break;
            case "TD": gs.Leading = -Num(ops, 1); MoveLine(Num(ops, 2), Num(ops, 1)); break;
            case "Tm":
                tm = new double[] { Num(ops, 6), Num(ops, 5), Num(ops, 4), Num(ops, 3), Num(ops, 2), Num(ops, 1) };
                tlm = (double[])tm.Clone();
                break;
            case "T*": MoveLine(0, -gs.Leading); break;
            case "Tj": if (ops.Count > 0) ShowText(ops[ops.Count - 1] as PdfString); break;
            case "'":
                MoveLine(0, -gs.Leading);
                if (ops.Count > 0) ShowText(ops[ops.Count - 1] as PdfString);
                break;
            case "\"":
                if (ops.Count >= 3) { gs.WordSpace = Num(ops, 3); gs.CharSpace = Num(ops, 2); }
                MoveLine(0, -gs.Leading);
                if (ops.Count > 0) ShowText(ops[ops.Count - 1] as PdfString);
                break;
            case "TJ":
                if (ops.Count > 0)
                {
                    List<object> items = ops[ops.Count - 1] as List<object>;
                    if (items == null) break;
                    foreach (object item in items)
                    {
                        if (item is double) Advance(-(double)item / 1000.0 * gs.FontSize * gs.HScale);
                        else ShowText(item as PdfString);
                    }
                }
                break;
            case "Do":
                if (ops.Count > 0 && ops[ops.Count - 1] is PdfName) RunForm(((PdfName)ops[ops.Count - 1]).Value, res, depth);
                break;
        }
    }

    private void RunForm(string name, Resources res, int depth)
    {
        string formRef;
        if (depth >= 10 || !res.XObjects.TryGetValue(name, out formRef)) return;
        PdfObject form = ResolveObject(formRef);
        if (form == null || form.Raw == null) return;
        Dictionary<string, string> d = ParseDict(form.Body);
        if (NameValue(d, "Subtype") != "/Form") return;
        string key = formRef.Trim();
        if (!activeForms.Add(key)) return;

        GraphicsState saved = gs.Clone();
        double[] savedTm = tm, savedTlm = tlm;
        List<string> matrix = ParseArray(Resolve(Get(d, "Matrix")));
        if (matrix.Count == 6)
        {
            double[] m = new double[6];
            for (int k = 0; k < 6; k++) m[k] = ToNumber(Resolve(matrix[k]));
            gs.Ctm = Multiply(m, gs.Ctm);
        }
        string formResources = Get(d, "Resources");
        RunContent(DecodeStream(form), formResources != null ? LoadResources(formResources) : res, depth + 1);

        gs = saved;
        tm = savedTm;
        tlm = savedTlm;
        activeForms.Remove(key);
    }

    private void MoveLine(double tx, double ty)
    {
        tlm = new double[] { tlm[0], tlm[1], tlm[2], tlm[3], tx * tlm[0] + ty * tlm[2] + tlm[4], tx * tlm[1] + ty * tlm[3] + tlm[5] };
        tm = (double[])tlm.Clone();
    }

    private void Advance(double tx)
    {
        tm[4] += tx * tm[0];
        tm[5] += tx * tm[1];
    }

    private void ShowText(PdfString str)
    {
        if (str == null || str.Bytes.Length == 0) return;
        FontInfo font = gs.Font ?? fallbackFont;
        double[] trm = Multiply(tm, gs.Ctm);
        double scale = Math.Sqrt(Math.Abs(trm[0] * trm[3] - trm[1] * trm[2]));
        double size = Math.Max(0.5, Math.Abs(gs.FontSize) * scale);
        PlaceRun(trm[4], trm[5], size);

        byte[] bytes = str.Bytes;
        int i = 0;
        while (i < bytes.Length)
        {
            int length = CodeLength(font, bytes, i);
            uint code = 0;
            for (int k = 0; k < length; k++) code = (code << 8) | bytes[i + k];
            i += length;

            string unicode = null;
            if (font.ToUnicode != null) font.ToUnicode.TryGetValue(code, out unicode);
            if (unicode == null && !font.Composite && font.SimpleMap != null && code < 256) unicode = font.SimpleMap[code];
            if (!string.IsNullOrEmpty(unicode)) AppendText(unicode);

            double width;
            if (!font.Widths.TryGetValue(code, out width)) width = font.DefaultWidth;
            double tx = width / 1000.0 * gs.FontSize + gs.CharSpace;
            if (length == 1 && code == 32) tx += gs.WordSpace;
            Advance(tx * gs.HScale);
        }

        double[] end = Multiply(tm, gs.Ctm);
        lastX = end[4];
        lastY = end[5];
    }

    private static int CodeLength(FontInfo font, byte[] bytes, int pos)
    {
        // Police simple : un octet par code, même si la table ToUnicode déclare
        // un espace de codes sur deux octets (cas fréquent des PDF Acrobat/InDesign).
        if (!font.Composite) return 1;
        if (font.CodeSpace.Count == 0) return Math.Min(2, bytes.Length - pos);
        for (int length = 1; length <= 4 && pos + length <= bytes.Length; length++)
        {
            uint code = 0;
            for (int k = 0; k < length; k++) code = (code << 8) | bytes[pos + k];
            foreach (CodeRange range in font.CodeSpace)
            {
                if (range.Length == length && code >= range.Low && code <= range.High) return length;
            }
        }
        return Math.Min(2, bytes.Length - pos);
    }

    // Reconstitue espaces, retours à la ligne et paragraphes à partir des positions.
    private void PlaceRun(double x, double y, double size)
    {
        if (!hasLast) { hasLast = true; return; }
        double dy = Math.Abs(y - lastY);
        double dx = x - lastX;
        if (dy > size * 0.5)
        {
            TrimTrailingSpace();
            output.Append('\n');
            if (dy > size * 1.9) output.Append('\n');
        }
        else if (dx > size * 0.15 || dx < -size * 0.5)
        {
            AppendSpace();
        }
    }

    private void AppendText(string value)
    {
        foreach (char c in value)
        {
            if (c == ' ' || c == '\u00A0') AppendSpace();
            else if (c == '\u00AD' || char.IsControl(c)) continue;
            else output.Append(c);
        }
    }

    private void AppendSpace()
    {
        if (output.Length == 0) return;
        char last = output[output.Length - 1];
        if (last != ' ' && last != '\n') output.Append(' ');
    }

    private void TrimTrailingSpace()
    {
        while (output.Length > 0 && output[output.Length - 1] == ' ') output.Length--;
    }

    private static string CleanOutput(string value)
    {
        StringBuilder sb = new StringBuilder(value.Length);
        foreach (char c in value)
        {
            switch (c)
            {
                case '\uFB00': sb.Append("ff"); break;
                case '\uFB01': sb.Append("fi"); break;
                case '\uFB02': sb.Append("fl"); break;
                case '\uFB03': sb.Append("ffi"); break;
                case '\uFB04': sb.Append("ffl"); break;
                case '\uFB05':
                case '\uFB06': sb.Append("st"); break;
                default: sb.Append(c); break;
            }
        }
        return Regex.Replace(sb.ToString(), @"\n{3,}", "\n\n").Trim();
    }

    // Écarte un résultat illisible (police sans table Unicode, encodage
    // propriétaire) pour laisser l'IA lire le PDF original.
    public static bool LooksReadable(string value)
    {
        if (string.IsNullOrWhiteSpace(value)) return false;
        int letters = 0, total = 0;
        foreach (char c in value)
        {
            if (char.IsWhiteSpace(c)) continue;
            total++;
            if (char.IsLetterOrDigit(c) && c < '\u0250') letters++;
            else if (".,;:!?'\"()[]-/%\u20AC$&+=*\u00AB\u00BB\u2019\u2018\u201C\u201D\u2013\u2014\u2026\u00B0@#_<>".IndexOf(c) >= 0) letters++;
        }
        return total >= 20 && letters >= total * 0.8;
    }

    // --------------------------------------------------------------- Outils

    private static double[] Identity()
    {
        return new double[] { 1, 0, 0, 1, 0, 0 };
    }

    private static double[] Multiply(double[] a, double[] b)
    {
        return new double[]
        {
            a[0] * b[0] + a[1] * b[2],
            a[0] * b[1] + a[1] * b[3],
            a[2] * b[0] + a[3] * b[2],
            a[2] * b[1] + a[3] * b[3],
            a[4] * b[0] + a[5] * b[2] + b[4],
            a[4] * b[1] + a[5] * b[3] + b[5]
        };
    }

    private static bool IsWhite(char c)
    {
        return c == ' ' || c == '\n' || c == '\r' || c == '\t' || c == '\f' || c == '\0';
    }

    private static bool IsDelimiter(char c)
    {
        return c == '(' || c == ')' || c == '<' || c == '>' || c == '[' || c == ']' || c == '{' || c == '}' || c == '/' || c == '%';
    }

    private static int HexValue(byte b)
    {
        if (b >= '0' && b <= '9') return b - '0';
        if (b >= 'a' && b <= 'f') return b - 'a' + 10;
        if (b >= 'A' && b <= 'F') return b - 'A' + 10;
        return -1;
    }

    private static string Clean(string hex)
    {
        return Regex.Replace(hex, @"\s+", "");
    }

    private static uint ParseHex(string hex)
    {
        uint value = 0;
        foreach (char c in hex)
        {
            int v = HexValue((byte)c);
            if (v >= 0) value = (value << 4) | (uint)v;
        }
        return value;
    }

    private static string Utf16(string hex)
    {
        if (hex.Length < 4)
        {
            return hex.Length >= 2 ? ((char)ParseHex(hex)).ToString() : "";
        }
        byte[] bytes = new byte[hex.Length / 2];
        for (int i = 0; i < bytes.Length; i++) bytes[i] = (byte)ParseHex(hex.Substring(i * 2, 2));
        return Encoding.BigEndianUnicode.GetString(bytes);
    }
}
