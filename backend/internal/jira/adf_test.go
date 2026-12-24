package jira

import (
	"strings"
	"testing"
)

func TestMarkdownADF(t *testing.T) {
	source := "# Heading\n\n**bold** and *emphasis* with [a link](https://example.test) and ~~deleted~~.  \nAnother line.\n\n1. first\n2. second\n\n> quote\n\n```go\nfmt.Println(1)\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |"
	doc := MarkdownToADF(source)
	if doc.Type != "doc" || doc.Version != 1 || len(doc.Content) != 6 {
		t.Fatalf("doc shape: %+v", doc)
	}
	for i, kind := range []string{"heading", "paragraph", "orderedList", "blockquote", "codeBlock", "table"} {
		if doc.Content[i].Type != kind {
			t.Fatalf("block %d: want %s, got %s", i, kind, doc.Content[i].Type)
		}
	}
	round := ADFToMarkdown(doc)
	for _, fragment := range []string{"# Heading", "**bold**", "*emphasis*", "[a link](https://example.test)", "~~deleted~~", "1. first", "> quote", "```go", "| a | b |"} {
		if !strings.Contains(round, fragment) {
			t.Errorf("missing %q in %q", fragment, round)
		}
	}
	empty := MarkdownToADF("")
	if len(empty.Content) != 1 || empty.Content[0].Type != "paragraph" {
		t.Fatalf("invalid empty document: %+v", empty)
	}
}

func TestReplyQuotesParentAuthorAndText(t *testing.T) {
	reply := ReplyADF("**Response**", "A Jira author", " First line \n second "+strings.Repeat("ø", 250))
	quote := reply.Content[0]
	if quote.Type != "blockquote" || quote.Content[0].PlainText() != "A Jira author wrote" {
		t.Fatalf("unexpected quote: %+v", quote)
	}
	excerpt := quote.Content[1].PlainText()
	if !strings.HasPrefix(excerpt, "First line second") || len([]rune(excerpt)) != 241 || !strings.HasSuffix(excerpt, "…") {
		t.Fatalf("invalid excerpt: %q", excerpt)
	}
	if reply.Content[1].PlainText() != "Response" {
		t.Fatal("reply text was lost")
	}
}
