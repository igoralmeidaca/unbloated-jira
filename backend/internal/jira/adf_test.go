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

func TestCommentADFSelectedMentions(t *testing.T) {
	text := "👋 **Hi @Ada Lovelace**, ask @Sam and leave @Sam as typed."
	first := len([]rune("👋 **Hi "))
	second := len([]rune("👋 **Hi @Ada Lovelace**, ask "))
	doc, err := CommentADF(text, []Mention{
		{Start: second, AccountID: "sam:123", DisplayName: "Sam"},
		{Start: first, AccountID: "ada", DisplayName: "Ada Lovelace"},
	})
	if err != nil {
		t.Fatal(err)
	}
	nodes := doc.Content[0].Content
	var mentions []Node
	for _, node := range nodes {
		if node.Type == "mention" {
			mentions = append(mentions, node)
		}
	}
	if len(mentions) != 2 || mentions[0].Attrs["id"] != "ada" || mentions[1].Attrs["id"] != "sam:123" ||
		mentions[0].Attrs["text"] != "@Ada Lovelace" || mentions[0].Attrs["accessLevel"] != "" {
		t.Fatalf("unexpected mentions: %+v", mentions)
	}
	if !strings.HasSuffix(doc.PlainText(), "leave @Sam as typed. ") {
		t.Fatalf("plain mention changed: %q", doc.PlainText())
	}
	reply := QuoteReply(doc, "Reporter", "Previous comment")
	if reply.Content[0].Type != "blockquote" || !strings.Contains(reply.PlainText(), "@Ada Lovelace") {
		t.Fatalf("reply lost mention: %+v", reply)
	}
	if _, err := CommentADF(text, []Mention{{Start: 0, AccountID: "ada", DisplayName: "Ada Lovelace"}}); err == nil {
		t.Fatal("invalid mention offset accepted")
	}
}
