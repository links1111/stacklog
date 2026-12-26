import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";

window.mountWriter = (element, source, resolve, upload, changed) => {
  const Picture = Image.extend({
    renderHTML({ HTMLAttributes: a }) {
      return ["img", { ...a, src: resolve(a.src) }];
    },
  });
  const insert = async (files) => {
    for (const file of files) {
      const src = await upload(file);
      if (!editor.isDestroyed)
        editor.chain().focus().setImage({ src, alt: "图片" }).run();
    }
  };
  function images(e, data) {
    if (!upload) return false;
    const files = Array.from(data?.files || []).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (!files.length) return false;
    e.preventDefault();
    e.stopPropagation();
    insert(files);
    return true;
  }
  const editor = new Editor({
    element,
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      Picture,
      Markdown,
      TableKit,
    ],
    content: source.value,
    contentType: "markdown",
    onUpdate() {
      source.value = editor.getMarkdown();
      changed();
    },
    editorProps: {
      handlePaste: (_, e) => images(e, e.clipboardData),
      handleDrop: (_, e) => images(e, e.dataTransfer),
    },
  });
  source.oninput = () =>
    editor.commands.setContent(source.value, { contentType: "markdown" });
  return { editor, insert };
};
