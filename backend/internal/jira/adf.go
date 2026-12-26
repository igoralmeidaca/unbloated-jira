package jira

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/google/uuid"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	ext "github.com/yuin/goldmark/extension/ast"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

type Node struct {
	Type    string         `json:"type"`
	Version int            `json:"version,omitempty"`
	Text    string         `json:"text,omitempty"`
	Attrs   map[string]any `json:"attrs,omitempty"`
	Marks   []Node         `json:"marks,omitempty"`
	Content []Node         `json:"content,omitempty"`
}

// HasCommentContent ignores empty containers and whitespace.
func (n Node) HasCommentContent() bool {
	switch n.Type {
	case "text":
		return strings.TrimSpace(n.Text) != ""
	case "media", "mediaInline":
		id, _ := n.Attrs["id"].(string)
		url, _ := n.Attrs["url"].(string)
		return strings.TrimSpace(id) != "" || (n.Attrs["type"] == "external" && strings.TrimSpace(url) != "")
	case "mention", "emoji", "status":
		return len(n.Attrs) > 0
	case "inlineCard", "blockCard", "embedCard", "date":
		return len(n.Attrs) > 0
	case "rule":
		return true
	}
	return slices.ContainsFunc(n.Content, Node.HasCommentContent)
}

var markdown = goldmark.New(goldmark.WithExtensions(extension.Table, extension.Strikethrough, extension.Linkify))

func MarkdownToADF(input string) Node {
	source := []byte(input)
	doc := Node{Type: "doc", Version: 1, Content: convertChildren(markdown.Parser().Parse(text.NewReader(source)), source, nil)}
	if len(doc.Content) == 0 {
		doc.Content = []Node{{Type: "paragraph"}}
	}
	return doc
}
func convertChildren(parent ast.Node, source []byte, marks []Node) []Node {
	var result []Node
	for n := parent.FirstChild(); n != nil; n = n.NextSibling() {
		result = append(result, convert(n, source, marks)...)
	}
	return result
}
func withMark(marks []Node, mark Node) []Node {
	return append(append([]Node(nil), marks...), mark)
}
func convert(n ast.Node, source []byte, marks []Node) []Node {
	node := Node{}
	switch x := n.(type) {
	case *ast.Paragraph, *ast.TextBlock:
		node.Type = "paragraph"
	case *ast.Heading:
		node.Type = "heading"
		node.Attrs = map[string]any{"level": x.Level}
	case *ast.Blockquote:
		node.Type = "blockquote"
	case *ast.List:
		node.Type = "bulletList"
		if x.IsOrdered() {
			node.Type = "orderedList"
			node.Attrs = map[string]any{"order": x.Start}
		}
	case *ast.ListItem:
		node.Type = "listItem"
	case *ast.ThematicBreak:
		return []Node{{Type: "rule"}}
	case *ast.FencedCodeBlock, *ast.CodeBlock:
		var code strings.Builder
		for i := 0; i < n.Lines().Len(); i++ {
			segment := n.Lines().At(i)
			code.Write(segment.Value(source))
		}
		node.Type = "codeBlock"
		if fenced, ok := x.(*ast.FencedCodeBlock); ok && len(fenced.Language(source)) > 0 {
			node.Attrs = map[string]any{"language": string(fenced.Language(source))}
		}
		if code.Len() > 0 {
			node.Content = []Node{{Type: "text", Text: strings.TrimSuffix(code.String(), "\n")}}
		}
		return []Node{node}
	case *ast.Text:
		var nodes []Node
		value := x.Value(source)
		if !x.IsRaw() {
			value = util.ResolveNumericReferences(util.ResolveEntityNames(util.UnescapePunctuations(value)))
		}
		if len(value) > 0 {
			nodes = append(nodes, Node{Type: "text", Text: string(value), Marks: marks})
		}
		if x.HardLineBreak() {
			nodes = append(nodes, Node{Type: "hardBreak"})
		} else if x.SoftLineBreak() {
			nodes = append(nodes, Node{Type: "text", Text: " ", Marks: marks})
		}
		return nodes
	case *ast.String:
		if len(x.Value) > 0 {
			return []Node{{Type: "text", Text: string(x.Value), Marks: marks}}
		}
		return nil
	case *ast.CodeSpan:
		var code strings.Builder
		for textNode := x.FirstChild(); textNode != nil; textNode = textNode.NextSibling() {
			code.WriteString(strings.ReplaceAll(string(textNode.Text(source)), "\n", " "))
		}
		if code.Len() == 0 {
			return nil
		}
		return []Node{{Type: "text", Text: code.String(), Marks: []Node{{Type: "code"}}}}
	case *ast.Emphasis:
		mark := "em"
		if x.Level == 2 {
			mark = "strong"
		}
		return convertChildren(n, source, withMark(marks, Node{Type: mark}))
	case *ext.Strikethrough:
		return convertChildren(n, source, withMark(marks, Node{Type: "strike"}))
	case *ast.Link:
		return convertChildren(n, source, withMark(marks, Node{Type: "link", Attrs: map[string]any{"href": string(x.Destination)}}))
	case *ast.AutoLink:
		return []Node{{Type: "text", Text: string(x.Label(source)), Marks: withMark(marks, Node{Type: "link", Attrs: map[string]any{"href": string(x.URL(source))}})}}
	case *ast.Image:
		return convertChildren(n, source, withMark(marks, Node{Type: "link", Attrs: map[string]any{"href": string(x.Destination)}}))
	case *ext.Table:
		node.Type = "table"
	case *ext.TableHeader:
		node.Type = "tableRow"
		node.Content = convertChildren(n, source, marks)
		for i := range node.Content {
			node.Content[i].Type = "tableHeader"
		}
		return []Node{node}
	case *ext.TableRow:
		node.Type = "tableRow"
	case *ext.TableCell:
		return []Node{{Type: "tableCell", Content: []Node{{Type: "paragraph", Content: convertChildren(n, source, marks)}}}}
	case *ast.RawHTML:
		return []Node{{Type: "text", Text: string(x.Text(source)), Marks: marks}}
	case *ast.HTMLBlock:
		value := strings.TrimSpace(string(x.Text(source)))
		if value == "" {
			return nil
		}
		return []Node{{Type: "paragraph", Content: []Node{{Type: "text", Text: value}}}}
	default:
		return convertChildren(n, source, marks)
	}
	node.Content = convertChildren(n, source, marks)
	if (node.Type == "paragraph" || node.Type == "heading") && len(node.Content) == 0 {
		return nil
	}
	return []Node{node}
}

// Mention identifies an explicitly selected Jira user at a Unicode code point offset.
type Mention struct {
	AccountID   string `json:"accountId"`
	DisplayName string `json:"displayName"`
	Start       int    `json:"start"`
}

func CommentADF(markdown string, mentions []Mention) (Node, error) {
	if len(mentions) == 0 {
		return MarkdownToADF(markdown), nil
	}
	if len(mentions) > 100 {
		return Node{}, fmt.Errorf("too many comment mentions")
	}
	mentions = slices.Clone(mentions)
	slices.SortFunc(mentions, func(a, b Mention) int {
		if a.Start < b.Start {
			return -1
		}
		if a.Start > b.Start {
			return 1
		}
		return 0
	})
	source := []rune(markdown)
	prefix := "\uE000" + uuid.NewString() + ":"
	var tagged strings.Builder
	last := 0
	for i, m := range mentions {
		label := "@" + m.DisplayName
		width := len([]rune(label))
		if m.AccountID == "" || len(m.AccountID) > 255 || strings.TrimSpace(m.DisplayName) == "" || len(m.DisplayName) > 255 ||
			strings.ContainsAny(m.DisplayName, "\r\n") || m.Start < last || m.Start > len(source)-width ||
			string(source[m.Start:m.Start+width]) != label {
			return Node{}, fmt.Errorf("invalid comment mention")
		}
		tagged.WriteString(string(source[last:m.Start]))
		fmt.Fprintf(&tagged, "%s%d\uE001", prefix, i)
		last = m.Start + width
	}
	tagged.WriteString(string(source[last:]))
	doc := MarkdownToADF(tagged.String())
	tokens := regexp.MustCompile(regexp.QuoteMeta(prefix) + `([0-9]+)\x{E001}`)
	expandMentions(&doc, mentions, tokens, false)
	return doc, nil
}

func expandMentions(parent *Node, mentions []Mention, tokens *regexp.Regexp, literal bool) {
	literal = literal || parent.Type == "codeBlock"
	var content []Node
	for _, node := range parent.Content {
		if node.Type != "text" {
			expandMentions(&node, mentions, tokens, literal)
			content = append(content, node)
			continue
		}
		matches := tokens.FindAllStringSubmatchIndex(node.Text, -1)
		if len(matches) == 0 {
			content = append(content, node)
			continue
		}
		last := 0
		isCode := literal || slices.ContainsFunc(node.Marks, func(mark Node) bool { return mark.Type == "code" })
		for _, match := range matches {
			if last < match[0] {
				content = append(content, Node{Type: "text", Text: node.Text[last:match[0]], Marks: node.Marks})
			}
			index, _ := strconv.Atoi(node.Text[match[2]:match[3]])
			mention := mentions[index]
			label := "@" + mention.DisplayName
			if isCode {
				content = append(content, Node{Type: "text", Text: label, Marks: node.Marks})
			} else {
				content = append(content, Node{Type: "mention", Attrs: map[string]any{"id": mention.AccountID, "text": label, "accessLevel": ""}})
			}
			last = match[1]
		}
		if last < len(node.Text) {
			content = append(content, Node{Type: "text", Text: node.Text[last:], Marks: node.Marks})
		}
	}
	parent.Content = content
}

func ReplyADF(markdown, author, excerpt string) Node {
	return QuoteReply(MarkdownToADF(markdown), author, excerpt)
}

func QuoteReply(doc Node, author, excerpt string) Node {
	excerpt = strings.Join(strings.Fields(excerpt), " ")
	runes := []rune(excerpt)
	if len(runes) > 240 {
		excerpt = string(runes[:240]) + "…"
	}
	label := author
	if label == "" {
		label = "Jira user"
	}
	paragraphs := []Node{{Type: "paragraph", Content: []Node{{Type: "text", Text: label + " wrote", Marks: []Node{{Type: "strong"}}}}}}
	if excerpt != "" {
		paragraphs = append(paragraphs, Node{Type: "paragraph", Content: []Node{{Type: "text", Text: excerpt}}})
	}
	doc.Content = append([]Node{{Type: "blockquote", Content: paragraphs}}, doc.Content...)
	return doc
}

func (n Node) PlainText() string {
	if n.Type == "text" {
		return n.Text
	}
	if n.Type == "mention" {
		s, _ := n.Attrs["text"].(string)
		return s
	}
	var result strings.Builder
	for _, child := range n.Content {
		result.WriteString(child.PlainText())
		switch child.Type {
		case "paragraph", "heading", "hardBreak", "listItem", "tableRow":
			result.WriteByte(' ')
		}
	}
	return result.String()
}

func ADFToMarkdown(n Node) string {
	children := func(separator string) string {
		values := make([]string, 0, len(n.Content))
		for _, child := range n.Content {
			values = append(values, ADFToMarkdown(child))
		}
		return strings.Join(values, separator)
	}
	attr := func(key string) string { return fmt.Sprint(n.Attrs[key]) }
	switch n.Type {
	case "doc":
		return children("\n\n")
	case "text":
		value := strings.Map(func(r rune) rune {
			if unicode.IsControl(r) && r != '\n' && r != '\t' {
				return -1
			}
			return r
		}, n.Text)
		for i := len(n.Marks) - 1; i >= 0; i-- {
			switch m := n.Marks[i]; m.Type {
			case "strong":
				value = "**" + value + "**"
			case "em":
				value = "*" + value + "*"
			case "strike":
				value = "~~" + value + "~~"
			case "code":
				value = "`" + value + "`"
			case "link":
				value = "[" + value + "](" + fmt.Sprint(m.Attrs["href"]) + ")"
			}
		}
		return value
	case "heading":
		level, _ := strconv.Atoi(attr("level"))
		return strings.Repeat("#", max(1, min(6, level))) + " " + children("")
	case "hardBreak":
		return "  \n"
	case "rule":
		return "---"
	case "blockquote":
		return "> " + strings.ReplaceAll(children("\n\n"), "\n", "\n> ")
	case "codeBlock":
		language, _ := n.Attrs["language"].(string)
		return "```" + language + "\n" + children("") + "\n```"
	case "bulletList", "orderedList":
		order, _ := strconv.Atoi(attr("order"))
		order = max(1, order)
		lines := make([]string, 0, len(n.Content))
		for i, item := range n.Content {
			prefix := "- "
			if n.Type == "orderedList" {
				prefix = fmt.Sprintf("%d. ", order+i)
			}
			lines = append(lines, prefix+strings.ReplaceAll(ADFToMarkdown(item), "\n", "\n"+strings.Repeat(" ", len(prefix))))
		}
		return strings.Join(lines, "\n")
	case "listItem":
		return children("\n")
	case "mention", "emoji", "status":
		for _, key := range []string{"text", "shortName"} {
			if value, ok := n.Attrs[key].(string); ok {
				return value
			}
		}
	case "inlineCard", "blockCard":
		return "<" + attr("url") + ">"
	case "table":
		if len(n.Content) == 0 {
			return ""
		}
		rows := []string{ADFToMarkdown(n.Content[0]), "| " + strings.Repeat("--- | ", len(n.Content[0].Content))}
		for _, row := range n.Content[1:] {
			rows = append(rows, ADFToMarkdown(row))
		}
		return strings.Join(rows, "\n")
	case "tableRow":
		return "| " + children(" | ") + " |"
	case "tableCell", "tableHeader":
		return strings.ReplaceAll(children(" "), "|", "\\|")
	}
	return children("")
}
