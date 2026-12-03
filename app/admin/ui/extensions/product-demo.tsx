"use client";

import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { Trash } from "@phosphor-icons/react";
import { cleanDemo } from "../../../../cms/demos";
import DemoPlayer from "../../../components/demos/DemoPlayer";
import { Button } from "../../../components/kit/button";
import DemoFields from "../DemoFields";
import { ProductDemoBase } from "./demo-schema";

function DemoView({ node, editor, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const config = cleanDemo(node.attrs);
  if (!config) return <NodeViewWrapper contentEditable={false}>This walkthrough is unavailable.</NodeViewWrapper>;
  return <NodeViewWrapper className="editor-product-demo" contentEditable={false}>
    {editor.isEditable && <><div className="editor-demo-toolbar"><span>Product demo</span><Button variant="ghost" size="icon-sm" aria-label="Remove product demo" onClick={deleteNode}><Trash size={16} /></Button></div><DemoFields value={config} onChange={value => updateAttributes(value)} /></>}
    <DemoPlayer key={config.scene} {...config} />
  </NodeViewWrapper>;
}
export const ProductDemo = ProductDemoBase.extend({ addNodeView: () => ReactNodeViewRenderer(DemoView) });
