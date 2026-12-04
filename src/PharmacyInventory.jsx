import React, { useState } from 'react'
import { request } from './api'
import { usePreferences } from './Preferences'
import { Badge, Button, Card, Detail, Field, Modal } from './ui'
import { money } from './Payment'

function ProductFields({ product, categories, tr }) {
  return <>
    <Field name="name" label={tr('Name')} defaultValue={product?.name} maxLength={150} required/>
    <Field name="sku" label="SKU" defaultValue={product?.sku} maxLength={80} required/>
    <Field name="price" label={tr('Price')} defaultValue={product?.price} type="number" min="0" step=".01" required/>
    <Field name="description" label={tr('Description')} defaultValue={product?.description}/>
    <Field label={tr('Category')}><select name="category" defaultValue={product?.category ?? ''}>
      <option value="">—</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select></Field>
    <label><input name="rx" type="checkbox" defaultChecked={product?.requires_prescription}/> {tr('Prescription required')}</label>
    {product && <label><input name="active" type="checkbox" defaultChecked={product.is_active}/> {tr('Available')}</label>}
  </>
}

export default function PharmacyInventory({ clinic, products, categories, stock, run, busy }) {
  const { tr } = usePreferences()
  const [editor, setEditor] = useState(null)
  const [problem, setProblem] = useState('')
  function open(type, item) {
    setProblem('')
    setEditor({ type, item })
  }
  function submit(callback) {
    return event => {
      event.preventDefault()
      const form = event.currentTarget
      const values = Object.fromEntries(new FormData(form))
      run(async () => {
        try {
          await callback(values)
          setEditor(null)
          form.reset()
        } catch (err) {
          setProblem(err.message)
          throw err
        }
      })
    }
  }
  function saveProduct(values, existing) {
    const body = {
      name: values.name.trim(), sku: values.sku.trim(), description: values.description.trim(),
      category: values.category || null, price: values.price, requires_prescription: values.rx === 'on',
    }
    if (existing) body.is_active = values.active === 'on'
    else body.clinic = clinic.id
    return request(existing ? 'products/' + existing.id + '/' : 'products/', { method: existing ? 'PATCH' : 'POST', body })
  }
  const categoryEditor = editor?.type === 'category'
  const productEditor = editor?.type === 'product'
  const deletingCategory = editor?.type === 'deleteCategory'
  const dialogTitle = productEditor ? 'Edit product' : categoryEditor ? 'Rename category' : deletingCategory ? 'Delete category' : 'Remove stock record'
  return <>
    <div className="halves">
      <Card><h2>{tr('Add category')}</h2>
        <form className="stack" onSubmit={submit(v => request('product-categories/', {method:'POST', body:{clinic:clinic.id,name:v.name.trim()}}))}>
          <Field name="name" label={tr('Name')} maxLength={100} required/><Button type="submit">{tr('Add category')}</Button>
        </form>
        {categories.map(c => <div className="between" key={c.id}><strong>{c.name}</strong><div className="row">
          <Button onClick={() => open('category', c)}>{tr('Rename category')}</Button>
          <Button onClick={() => open('deleteCategory', c)}>{tr('Delete category')}</Button>
        </div></div>)}
      </Card>
      <Card><h2>{tr('Add product')}</h2><form className="stack" onSubmit={submit(v => saveProduct(v))}>
        <ProductFields categories={categories} tr={tr}/><Button type="submit">{tr('Add product')}</Button>
      </form></Card>
    </div>
    <div className="service-grid">{products.map(product => {
      const row = stock.find(s => s.product === product.id)
      return <Card key={product.id}>
        <h2>{product.name}</h2><small>{product.sku}</small>
        <Detail label={tr('Price')}>{money(product.price)}</Detail>
        {!product.is_active && <Badge>{tr('Inactive')}</Badge>}
        <Button onClick={() => open('product', product)}>{tr('Edit product')}</Button>
        <form key={product.quantity} className="stack" onSubmit={submit(v => request(row ? 'stock/'+row.id+'/' : 'stock/', {
          method:row?'PATCH':'POST', body:{product:product.id,quantity:Number(v.quantity)}
        }))}>
          <Field name="quantity" label={tr('In stock')} type="number" min="0" max="2147483647" step="1" defaultValue={product.quantity} required/>
          <Button type="submit">{tr('Save stock')}</Button>
        </form>
        {row && <Button onClick={() => open('deleteStock', {id:row.id,name:product.name})}>{tr('Remove stock record')}</Button>}
      </Card>
    })}</div>
    {editor && <Modal title={tr(dialogTitle)} onClose={() => !busy && setEditor(null)}>
      <form className="stack" onSubmit={submit(values => {
        if (productEditor) return saveProduct(values, editor.item)
        if (categoryEditor) return request('product-categories/'+editor.item.id+'/', {method:'PATCH',body:{name:values.name.trim()}})
        return request((deletingCategory?'product-categories/':'stock/') + editor.item.id + '/', {method:'DELETE'})
      })}>
        {productEditor ? <ProductFields product={editor.item} categories={categories} tr={tr}/>
          : categoryEditor ? <Field name="name" label={tr('Name')} defaultValue={editor.item.name} maxLength={100} required/>
          : <><p>{editor.item.name}</p><small>{tr(deletingCategory ? 'Products in this category will become uncategorized.' : 'This sets the available quantity to zero.')}</small></>}
        {problem && <p role="alert">{tr(problem)}</p>}
        <div className="row"><Button disabled={busy} onClick={() => setEditor(null)}>{tr('Cancel')}</Button>
          <Button type="submit" disabled={busy} tone="primary">{tr(productEditor?'Save product':categoryEditor?'Save changes':dialogTitle)}</Button></div>
      </form>
    </Modal>}
  </>
}
